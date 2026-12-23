"""按运行实例计时，关机前重新核对设备、活跃信号和租约。"""

import os
import signal
import subprocess
import sys
import time

from . import idle_agent, pool
from .discovery import ios_devices, sdk_tool
from .idle_signals import Signals, foreground, host_signals, processes, sample, threshold_seconds
from .idle_state import advance_timer, records
from .models import LeaseError
from .store import dead, transaction


def config(root):
    path = root / "pool.json"
    data = pool.read_json(path) if path.exists() else pool.from_orca(initial=True)[0]
    pool.validate(data)
    return data


def lease_signals(instance, store, result=None):
    d = instance.device
    for leases, reason in ((store.active, "lease"), (store.pruned, "released")):
        for row in leases:
            if row["platform"] == d.platform and row["selector"] == d.selector:
                if result is not None and reason == "lease":
                    result["leasedBy"] = row["owner"]
                return [reason]
    return []


def observe(instance, result, signals, store, previous):
    d = instance.device
    now = store.now
    if previous.get("pid") != instance.pid:
        previous = {}
    record = dict(previous, device=d.device, pid=instance.pid, sampled_at=now)
    elapsed, touched = advance_timer(record, now, signals.activity, result["thresholdSeconds"] * 1000)
    reasons = signals.reasons + lease_signals(instance, store, result)
    if reasons or signals.problem:
        record["idle_since_at"] = None
    if touched:
        reasons.append("user_activity")
    result.update(reasons=reasons, idleSeconds=0)
    if reasons:
        record["last_active_at"] = now
        result["action"] = "active"
    elif signals.problem:
        result.update(action="skipped", reasons=[signals.problem])
    else:
        result["idleSeconds"] = elapsed
        due = elapsed >= result["thresholdSeconds"]
        result["action"] = "would_shutdown" if due else "waiting"
    return record


def start_shutdown(instance, data):
    if not instance.safe(data):
        raise ValueError("无法确认目标为运行中的模拟器")
    d = instance.device
    if d.platform == "ios":
        cmd = ["/usr/bin/xcrun", "simctl", "shutdown", d.selector]
    elif d.online:
        cmd = [sdk_tool("platform-tools/adb"), "-s", d.runtime_serial, "emu", "kill"]
    else:
        os.kill(instance.pid, signal.SIGTERM)
        return None
    return subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            encoding="utf-8", errors="replace")


def ios_timeout(root, instance, data, warnings, original):
    d = instance.device
    state = next((x.state for x in ios_devices(data["ios"], warnings)
                  if x.selector == d.selector), None)
    if state == "Shutdown":
        return "simctl 超时后确认已关机"
    if state != "Shutting Down":
        raise TimeoutError("simctl 超时，未确认目标处于 Shutting Down")
    ps = processes(warnings)
    front = foreground(warnings)
    targets = [p.pid for p in ps if p.launchd(d.selector)]
    if targets != [instance.pid] or not front or host_signals(instance, ps, front):
        raise TimeoutError("simctl 超时，无法确认原 launchd_sim 仍空闲")
    with transaction(root) as store:
        if lease_signals(instance, store):
            raise TimeoutError("simctl 超时，租约已变化")
        with records(root) as state:
            if state.get(instance.key) != original:
                raise TimeoutError("simctl 超时，设备空闲状态已变化")
        os.kill(instance.pid, signal.SIGTERM)
    return f"simctl 超时，{d.selector} 仍在 Shutting Down，已向 launchd_sim {instance.pid} 发送 SIGTERM"


def finish_shutdown(root, instance, data, process, warnings, record):
    ios = instance.device.platform == "ios"
    if process:
        try:
            stdout, stderr = process.communicate(timeout=20 if ios else 5)
        except subprocess.TimeoutExpired:
            # 只终止本次启动的命令行客户端。
            process.terminate()
            try:
                process.communicate(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
                process.stdout.close()
                process.stderr.close()
            if ios:
                return ios_timeout(root, instance, data, warnings, record)
            raise TimeoutError("adb emu kill 超时")
        if process.returncode or stdout.startswith("KO"):
            raise OSError((stderr or stdout).strip() or f"关机命令退出码 {process.returncode}")
    if ios:
        return "simctl shutdown"
    method = "adb emu kill" if process else f"SIGTERM qemu-system pid={instance.pid}"
    end = time.monotonic() + 25
    while not dead(instance.pid):
        if time.monotonic() >= end:
            raise TimeoutError(f"{method} 后等待 25 秒仍未退出，保留进程")
        time.sleep(0.5)
    return method


def confirm(root, instance, result, warnings):
    data = config(root)
    _, signals = next(sample(data, warnings, instance), (None, Signals([], "instance_changed")))
    # 在同一次租约事务中复核并发出命令。等待实际退出时不占租约锁。
    with transaction(root) as store:
        with records(root, write=True) as state:
            previous = state.get(instance.key, {})
            record = observe(instance, result, signals, store, previous)
            state[instance.key] = record
            if result["action"] != "would_shutdown":
                return
            # 先消耗这次关机资格，避免并行巡检重复发指令。
            record["idle_since_at"] = None
        process = start_shutdown(instance, data)
    result["detail"] = finish_shutdown(root, instance, data, process, warnings, record)
    result["action"] = "shutdown"


def sweep(root, args):
    warnings = []
    if not args.dry_run:
        idle_agent.truncate_log(root)
    data = config(root)
    samples = []
    for instance, signals in sample(data, warnings):
        d = instance.device
        pooled = d.in_pool and not d.excluded
        result = dict(d.as_json(), group="pool" if pooled else "manual",
                      thresholdSeconds=threshold_seconds(d, args))
        samples.append((instance, result, signals))

    with transaction(root, preview=args.dry_run) as store:
        with records(root, write=not args.dry_run) as state:
            previous = state.copy()
            state.clear()
            for instance, result, signals in samples:
                state[instance.key] = observe(instance, result, signals, store,
                                              previous.get(instance.key, {}))

    if not args.dry_run:
        for instance, result, _ in samples:
            if result["action"] == "would_shutdown":
                try:
                    confirm(root, instance, result, warnings)
                except (OSError, ValueError, subprocess.SubprocessError) as exc:
                    result.update(action="error", detail=str(exc))
    return {"dryRun": args.dry_run, "sampledAt": store.now,
            "devices": [row[1] for row in samples], "warnings": warnings}


def run(args):
    if sys.platform != "darwin":
        raise LeaseError("INVALID_ARGUMENT", "空闲巡检仅支持 macOS")
    root = pool.home(create=args.action == "install" or
                     (args.action == "sweep" and not args.dry_run)).resolve()
    if args.action == "sweep":
        return sweep(root, args)
    agent = idle_agent.manage(root, args)
    with records(root) as state:
        return {"launchAgent": agent, "state": state}
