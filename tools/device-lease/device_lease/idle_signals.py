"""本机运行实例和空闲信号。所有命令只读，不请求辅助功能权限。"""

from collections import defaultdict
from dataclasses import dataclass
import re
from typing import Optional

from .discovery import android_transports, emulator_serial, ios_devices, query, sdk_tool
from .models import Candidate

IOS_FRONT = {"com.apple.dt.devices", "com.apple.iphonesimulator", "com.apple.dt.xcode"}
IOS_TOOLS = {"xcodebuild", "simctl", "debugserver", "lldb", "lldb-rpc-server"}
ANDROID_TOOLS = {"scrcpy", "adb", "gradle", "gradlew"}


@dataclass(frozen=True)
class Process:
    pid: int
    ppid: int
    flags: int
    command: str
    args: str

    @property
    def avd(self):
        if self.command.startswith("qemu-system-"):
            match = re.search(r"(?:^|\s)-avd\s+([a-zA-Z0-9_.-]+)(?=\s|$)", self.args)
            if match:
                return match[1]
        return None

    @property
    def serial(self):
        match = re.search(r"(?:^|\s)-ports?\s+(\d+)(?=,|\s|$)", self.args)
        return "emulator-" + match[1] if match else None

    def launchd(self, udid):
        return self.command == "launchd_sim" and f"/Devices/{udid}/" in self.args


def processes(warnings):
    listing = query(["/bin/ps", "-axo", "pid=,ppid=,flags=,args="], warnings)
    # macOS 的 comm 只有在最后一列才不会截断，args 也不会转义路径里的空格。
    commands = query(["/bin/ps", "-axo", "pid=,comm="], warnings)
    executables = {}
    for line in (commands or "").splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2:
            executables[parts[0]] = parts[1]
    result = []
    for line in (listing or "").splitlines():
        parts = line.split(None, 3)
        if len(parts) != 4:
            continue
        pid, ppid, flags, cmd = parts
        executable = executables.get(pid)
        if not executable:
            continue
        name = executable.rsplit("/", 1)[-1]
        args = cmd.removeprefix(executable + " ") if cmd != executable else ""
        try:
            result.append(Process(int(pid), int(ppid), int(flags, 16), name, args))
        except ValueError:
            warnings.append("无法解析 ps 进程标志")
            return []
    return result


def foreground(warnings):
    front = query(["/usr/bin/lsappinfo", "front"], warnings)
    if not front or not front.strip().startswith("ASN:"):
        return None
    info = query(["/usr/bin/lsappinfo", "info", "-only", "name,bundleid,pid",
                  front.strip()], warnings) or ""
    name = re.search(r'^\s*"([^"]+)"|(?:name|LSDisplayName)"?\s*=\s*"([^"]+)"', info, re.I)
    bundle = re.search(r'bundleid"?\s*=\s*"?([\w.-]+)', info, re.I)
    pid = re.search(r'\bpid"?\s*=\s*(\d+)', info, re.I)
    if not pid or not (name or bundle):
        return None
    return (bundle[1].lower() if bundle else "", (name[1] or name[2]).lower() if name else "",
            int(pid[1]))


@dataclass(frozen=True)
class Instance:
    device: Candidate
    pid: Optional[int]

    @property
    def key(self):
        return f"{self.device.platform}:{self.device.selector}"

    def safe(self, pool):
        d = self.device
        if not self.pid or self.pid <= 1:
            return False
        if d.platform == "ios":
            return (d.kind == "simulator" and d.state == "Booted"
                    and bool(re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", d.selector)))
        physical = pool["android"]["physical"]
        return (d.platform == "android" and d.kind == "emulator" and d.state in ("device", "offline")
                and emulator_serial(d.runtime_serial) and d.selector == d.device
                and d.selector not in physical and d.selector not in physical.values()
                and d.runtime_serial not in physical.values())


def instances(pool, ps, ios, transports):
    for d in ios:
        if d.state == "Booted":
            matches = [p.pid for p in ps if p.launchd(d.selector)]
            yield Instance(d, matches[0] if len(matches) == 1 else None)
    config = pool["android"]
    online = defaultdict(list)
    offline = set()
    hosts = defaultdict(list)
    if transports is not None:
        for p in ps:
            if p.avd:
                hosts[p.avd].append(p)
    unresolved = False
    for kind, serial, state, name in transports or []:
        if kind == "emulator":
            if state == "offline":
                offline.add(serial)
            elif name:
                online[name].append(serial)
            else:
                unresolved = True

    # 没有显式 -port 时，仅在剩余 AVD 与离线 serial 一一对应时关联。
    unknown = [name for name, group in hosts.items() if name not in online and not group[0].serial]
    ports = [p.serial for group in hosts.values() for p in group if p.serial]
    remaining = offline - set(ports)
    for name in sorted(hosts.keys() | online.keys()):
        group = hosts[name]
        host = group[0] if len(group) == 1 else None
        serial = None
        if name in online:
            if len(online[name]) == 1 and (not host or host.serial in (None, online[name][0])):
                serial = online[name][0]
        elif host and host.serial in offline and ports.count(host.serial) == 1:
            serial = host.serial
        elif host and not host.serial and not unresolved and len(unknown) == len(remaining) == 1:
            serial = next(iter(remaining))
        d = Candidate("android", name, name, "emulator", serial,
                      "device" if name in online else "offline",
                      name in config["emulators"], name in config["excludedEmulators"])
        yield Instance(d, host.pid if host else None)


def contains_arg(args, value):
    return re.search(r"(?<![\w.-])" + re.escape(value) + r"(?![\w.-])", args)


def host_signals(instance, ps, front):
    d = instance.device
    reasons = []
    if front:
        bundle, name, pid = front
        if d.platform == "ios":
            if bundle in IOS_FRONT or name in ("device hub", "simulator", "xcode"):
                reasons.append("foreground:" + (bundle or name))
        elif (bundle in ("com.google.android.studio", "scrcpy") or name in ("android studio", "scrcpy")
              or bundle.endswith(".scrcpy") or pid == instance.pid):
            reasons.append("foreground:" + (bundle or name))
    for p in ps:
        if d.platform == "ios":
            if p.ppid == instance.pid and p.flags & 0x800:
                reasons.append("P_TRACED")
            if p.command in IOS_TOOLS and d.selector.lower() in p.args.lower():
                reasons.append("process:" + p.command)
        elif (p.command in ANDROID_TOOLS or "org.gradle." in p.args and p.command == "java"):
            if contains_arg(p.args, d.selector) or contains_arg(p.args, d.runtime_serial):
                reasons.append("process:" + p.command)
    return list(dict.fromkeys(reasons))


def user_idle_ms(output):
    # 新版 Android 把时间移到了 Display Group 下，字段不再带 m 前缀。
    matches = re.findall(r"\b(?:mLast|last)UserActivityTime(?:NoChangeLights)?\s*=\s*(\d+)"
                         r"(?:\s*\((\d+)\s*ms ago\))?", output)
    if not matches:
        return None
    latest = max(int(stamp) for stamp, _ in matches)
    ages = [int(age) for stamp, age in matches if int(stamp) == latest and age]
    if ages:
        return min(ages), latest

    # 某些版本只给其他活动或唤醒字段附带相对时间。
    wake = re.findall(r"\bmLast(?:Wake|Sleep)Time\s*=\s*(\d+)\s*\((\d+)\s*ms ago\)", output)
    clocks = [int(stamp) + int(age) for stamp, age in matches + wake if age]
    if clocks:
        return max(0, min(clocks) - latest), latest
    uptime = re.search(r"\b(?:uptime(?:Millis)?|now)\s*[:=]\s*(\d+)", output, re.I)
    if uptime:
        return max(0, int(uptime[1]) - latest), latest
    return None


def android_signals(serial, warnings):
    adb = [sdk_tool("platform-tools/adb"), "-s", serial]
    forwards = query([*adb, "forward", "--list"], warnings)
    power = query([*adb, "shell", "dumpsys", "power"], warnings)
    reasons = []
    for line in (forwards or "").splitlines():
        fields = line.split()
        if len(fields) >= 3 and fields[0] == serial and fields[-1].startswith("jdwp:"):
            reasons.append("jdwp")
            break
    return reasons, user_idle_ms(power or ""), forwards is not None


def threshold_seconds(device, args):
    if device.in_pool and not device.excluded:
        return args.pool_idle_minutes * 60
    return args.manual_idle_minutes * 60


@dataclass
class Signals:
    reasons: list
    problem: Optional[str] = None
    activity: Optional[tuple] = None


def sample(pool, warnings, target=None):
    platform = target.device.platform if target else None
    ios = list(ios_devices(pool["ios"], warnings)) if platform != "android" else []
    transports = None
    if platform != "ios":
        transports = android_transports(pool["android"], warnings) or []
    activity = {}
    for kind, serial, _, name in transports or []:
        if kind == "emulator" and name and (not target or serial == target.device.runtime_serial):
            activity[serial] = android_signals(serial, warnings)

    # 先完成可能较慢的设备查询，最后一次性采样宿主进程与前台。
    ps = processes(warnings)
    front = foreground(warnings)
    for instance in instances(pool, ps, ios, transports):
        if target and target != instance:
            continue
        if not instance.safe(pool):
            yield instance, Signals([], "unverified_instance")
            continue
        signals = Signals(host_signals(instance, ps, front))
        if not front:
            signals.problem = "foreground_unavailable"
        if instance.device.platform == "android" and instance.device.online:
            reasons, signals.activity, complete = activity[instance.device.runtime_serial]
            signals.reasons.extend(reasons)
            if not complete or signals.activity is None:
                signals.problem = "android_probe_failed"
        yield instance, signals
