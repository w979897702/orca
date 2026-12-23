"""当前 macOS 登录用户的空闲巡检 LaunchAgent。"""

import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

from .models import LeaseError
from .idle_state import records

LABEL = "local.device-lease.idle-shutdown"
LOG = "idle-shutdown.log"


def truncate_log(root):
    path = root / LOG
    if path.exists() and path.stat().st_size >= 4 * 1024 * 1024:
        with path.open("r+b") as file:
            file.truncate(0)


def sync_runtime(root):
    source = Path(__file__).resolve().parents[1]
    runtime = root / "runtime"
    # launchd 可能无权读取桌面。先在同一文件系统备齐文件，再整目录替换。
    with TemporaryDirectory(dir=root, prefix=".idle-runtime-") as tmp:
        staged = Path(tmp) / "new"
        previous = Path(tmp) / "previous"
        package = staged / "device_lease"
        package.mkdir(parents=True)
        shutil.copy(source / "device-lease", staged)
        for module in (source / "device_lease").iterdir():
            if module.suffix == ".py" and module.is_file():
                shutil.copy(module, package)
        if runtime.exists():
            os.replace(runtime, previous)
        try:
            os.replace(staged, runtime)
        except OSError:
            if previous.exists():
                os.replace(previous, runtime)
            raise


def plist(root, args):
    entry = root / "runtime" / "device-lease"
    log = str(root / LOG)
    environment = {"DEVICE_LEASE_HOME": str(root), "ORCA_BACKGROUND_LAUNCH": "1"}
    for key in ("ANDROID_HOME", "ANDROID_SDK_ROOT", "DEVICE_LEASE_ORCA_CONFIG"):
        if os.getenv(key):
            environment[key] = os.environ[key]
    return {
        "Label": LABEL, "ProcessType": "Background", "RunAtLoad": True,
        "StartInterval": args.interval_seconds,
        "ProgramArguments": [
            "/usr/bin/python3", str(entry), "idle", "sweep",
            "--pool-idle-minutes", str(args.pool_idle_minutes),
            "--manual-idle-minutes", str(args.manual_idle_minutes), "--json",
        ],
        "EnvironmentVariables": environment,
        "StandardOutPath": log, "StandardErrorPath": log,
    }


def launchctl(*args):
    try:
        result = subprocess.run(["/bin/launchctl", *args], timeout=10, capture_output=True,
                                encoding="utf-8", errors="replace")
    except subprocess.TimeoutExpired as exc:
        raise LeaseError("INTERNAL_ERROR", f"launchctl {args[0]} 超时") from exc
    if result.returncode:
        if args[0] in ("print", "bootout") and result.returncode == 113:
            return None
        raise LeaseError("INTERNAL_ERROR", f"launchctl {args[0]} 失败，{result.stderr.strip()}")
    return result.stdout


def manage(root, args):
    domain = f"gui/{os.getuid()}"
    target = f"{domain}/{LABEL}"
    path = Path.home() / "Library/LaunchAgents" / f"{LABEL}.plist"
    info = launchctl("print", target)
    if args.action != "status":
        if info is not None:
            launchctl("bootout", target)
        if args.action == "install":
            sync_runtime(root)
            # 停用期间的活动未知，重新安装后从首次巡检开始计时。
            if (root / "idle-state.json").exists():
                with records(root, write=True) as state:
                    for item in state.values():
                        item["idle_since_at"] = None
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(plistlib.dumps(plist(root, args)))
            launchctl("bootstrap", domain, str(path))
        else:
            path.unlink(missing_ok=True)
            runtime = root / "runtime"
            if runtime.exists():
                shutil.rmtree(runtime)
        info = launchctl("print", target)
    last_exit = re.search(r"^\s*last exit code\s*=\s*(-?\d+)\s*$", info or "", re.M)
    return {"label": LABEL, "path": str(path), "installed": path.is_file(),
            "loaded": info is not None, "running": bool(re.search(r"\bstate = running\b", info or "")),
            "lastExitCode": int(last_exit[1]) if last_exit else None}
