"""只读查询 Android SDK 和 CoreSimulator，按池顺序整理设备。"""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from .models import Candidate, PLATFORMS
from .pool import POOL_KEYS


def sdk_tool(relative):
    for root in (os.getenv("ANDROID_HOME"), os.getenv("ANDROID_SDK_ROOT"), "~/Library/Android/sdk"):
        if root:
            path = Path(root).expanduser() / relative
            if path.is_file() and os.access(path, os.X_OK):
                return str(path)
    name = Path(relative).name
    return shutil.which(name) or name


def query(command, warnings):
    try:
        return subprocess.run(command, check=True, timeout=5, capture_output=True,
                              encoding="utf-8", errors="replace").stdout
    except (OSError, subprocess.SubprocessError) as exc:
        message = (exc.stderr or "").strip() if isinstance(exc, subprocess.CalledProcessError) else ""
        warnings.append(f"{' '.join(command)} 查询失败，{message or exc}")
        return None


def emulator_serial(serial):
    return bool(re.fullmatch(r"emulator-[0-9]+", serial or ""))


def android_transports(config, warnings):
    adb = sdk_tool("platform-tools/adb")
    listing = query([adb, "devices", "-l"], warnings)
    if listing is None:
        return None
    transports = []
    for line in listing.splitlines():
        parts = line.split()
        if len(parts) < 2 or line.startswith(("List of devices", "*")):
            continue
        serial, state = parts[:2]
        if serial.startswith("emulator-") and not emulator_serial(serial):
            warnings.append(f"跳过格式错误的模拟器序列号 {serial}")
            continue
        if (not emulator_serial(serial) or serial in config["physical"].values()
                or any(field.startswith("usb:") for field in parts[2:])):
            if ":" not in serial and "._adb-tls-" not in serial:
                transports.append(("usb", serial, state, None))
            continue
        name = None
        if state == "device":
            response = query([adb, "-s", serial, "emu", "avd", "name"], warnings)
            if response is not None:
                lines = [s.strip() for s in response.splitlines() if s.strip()]
                if lines and lines[0] not in ("OK", "KO") and not lines[0].startswith(("KO:", "error:")):
                    name = lines[0]
                else:
                    warnings.append(f"跳过 {serial}，未取得 AVD 名称")
        transports.append(("emulator", serial, state, name))
    return transports


def android_devices(config, warnings):
    emulator = sdk_tool("emulator/emulator")
    aliases = {serial: name for name, serial in config["physical"].items()}
    physical = {}
    running = {}
    for kind, serial, state, name in android_transports(config, warnings) or []:
        if kind == "usb":
            physical[serial] = state
            continue
        if state != "device":
            warnings.append(f"跳过 {serial}，状态为 {state}")
            continue
        if not name:
            continue
        if name in running:
            warnings.append(f"跳过 {serial}，AVD {name} 已对应 {running[name]}")
            continue
        running[name] = serial

    for serial in dict.fromkeys([*aliases, *physical]):
        if serial in physical:
            yield Candidate("android", aliases.get(serial, serial), serial, "usb", serial,
                            physical[serial], serial in aliases)
        else:
            warnings.append(f"未发现 USB 真机 {aliases[serial]} ({serial})")

    installed = query([emulator, "-list-avds"], warnings) or ""
    avds = dict.fromkeys(line.strip() for line in installed.splitlines() if line.strip())
    avds.update(running)
    for name in dict.fromkeys([*config["emulators"], *avds]):
        if name not in avds:
            warnings.append(f"本机未发现池内 AVD {name}")
            continue
        serial = running.get(name)
        yield Candidate("android", name, name, "emulator", serial,
                        "device" if serial else "Shutdown", name in config["emulators"],
                        name in config["excludedEmulators"])


def ios_devices(config, warnings):
    output = query(["/usr/bin/xcrun", "simctl", "list", "devices", "available", "--json"], warnings)
    if not output:
        return
    try:
        runtimes = json.loads(output)["devices"]
        if not isinstance(runtimes, dict):
            raise ValueError("devices 应为对象")
    except (KeyError, TypeError, ValueError) as exc:
        warnings.append(f"无法解析 simctl 输出，{exc}")
        return
    by_name = {}
    for runtime, devices in runtimes.items():
        if not runtime.startswith("com.apple.CoreSimulator.SimRuntime.iOS-"):
            continue
        if not isinstance(devices, list):
            warnings.append(f"跳过格式错误的模拟器列表 {runtime}")
            continue
        for item in devices:
            if not isinstance(item, dict):
                warnings.append(f"跳过格式错误的模拟器记录 {runtime}")
                continue
            if not item.get("isAvailable", True):
                continue
            name, udid, state = item.get("name"), item.get("udid"), item.get("state")
            if not all(isinstance(v, str) and v for v in (name, udid, state)):
                warnings.append(f"跳过信息不全的 iOS 模拟器 {udid or name}")
                continue
            by_name.setdefault(name, []).append(Candidate(
                "ios", name, udid, "simulator", udid, state, name in config["simulators"],
                name in config["excludedSimulators"]))
    for name in dict.fromkeys([*config["simulators"], *by_name]):
        if name not in by_name:
            warnings.append(f"本机未发现池内 iOS 模拟器 {name}")
            continue
        yield from by_name[name]


def discover(pool, platform=None):
    warnings = []
    devices = {p: [] for p in PLATFORMS}
    for p, scan in (("android", android_devices), ("ios", ios_devices)):
        if platform is None or p == platform:
            devices[p] = list(scan(pool[p], warnings))
    return devices, warnings


def resolve(value, platform, devices, pool, leases):
    """运行序列号只按本次扫描解析，避免端口复用后误释旧租约。"""
    current = devices[platform]
    if any(c.selector == value for c in current):
        return value
    if any(row["platform"] == platform and row["selector"] == value for row in leases):
        return value
    for c in current:
        if c.runtime_serial == value:
            return c.selector
    if platform == "android" and value in pool["android"]["physical"]:
        return pool["android"]["physical"][value]
    for c in current:
        if c.device == value:
            return c.selector
    for row in leases:
        if row["platform"] == platform and row["device"] == value:
            return row["selector"]
    return value


def excluded(pool, platform, value):
    return value in pool[platform][POOL_KEYS[platform][1]]
