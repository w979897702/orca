"""设备池的校验、首次迁移和原子更新。"""

import fcntl
import json
import os
from pathlib import Path
import sys
import tempfile

from .models import invalid

POOL_KEYS = {
    "android": ("emulators", "excludedEmulators"),
    "ios": ("simulators", "excludedSimulators"),
}


def home(*, create=True):
    root = os.getenv("DEVICE_LEASE_HOME") or "~/.local/share/device-lease"
    path = Path(root).expanduser()
    if create:
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


def read_json(path):
    try:
        data = sys.stdin.read() if path == "-" else Path(path).expanduser().read_text(encoding="utf-8")
        return json.loads(data)
    except (OSError, ValueError) as exc:
        invalid(f"无法读取 JSON 文件 {path}，{exc}")


def text(value):
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def check_names(names, key):
    if not isinstance(names, list) or not all(text(name) for name in names):
        invalid(f"{key} 必须是非空字符串组成的数组")
    if len(set(names)) != len(names):
        invalid(f"{key} 不能含有重复设备")


def validate(pool):
    if not isinstance(pool, dict) or set(pool) != {"schemaVersion", "android", "ios"}:
        invalid("设备池必须含 schemaVersion、android 和 ios")
    if type(pool["schemaVersion"]) is not int or pool["schemaVersion"] != 1:
        invalid("设备池仅支持 schemaVersion 1")
    for platform, (names, excluded) in POOL_KEYS.items():
        part = pool[platform]
        keys = {names, excluded}
        if platform == "android":
            keys.add("physical")
        if not isinstance(part, dict) or set(part) != keys:
            invalid(f"{platform} 字段应为 {sorted(keys)}")
        check_names(part[names], names)
        check_names(part[excluded], excluded)
        conflict = set(part[names]).intersection(part[excluded])
        if conflict:
            invalid(f"{names} 含排除项 {sorted(conflict)}")
    physical = pool["android"]["physical"]
    if not isinstance(physical, dict) or not all(text(k) and text(v) for k, v in physical.items()):
        invalid("physical 必须是别名到 serial 的映射")
    if len(set(physical.values())) != len(physical):
        invalid("真机 serial 不可重复")


def from_orca(override=None, *, initial=False):
    path = Path(override or os.getenv("DEVICE_LEASE_ORCA_CONFIG") or
                "~/Library/Application Support/orca/work-board/local-config.json").expanduser()
    migrated = not (initial and not path.exists())
    config = read_json(path) if migrated else {}
    if not isinstance(config, dict) or not isinstance(config.get("simulatorPool", {}), dict):
        invalid(f"{path} 中的 Orca 配置格式错误")
    simulators = config.get("simulatorPool", {})
    pool = {"schemaVersion": 1, "android": {"physical": config.get("blackSharkDevices", {})}, "ios": {}}
    for platform, (names, excluded) in POOL_KEYS.items():
        devices = simulators.get(platform, [])
        check_names(devices, f"simulatorPool.{platform}")
        pool[platform][names] = [name for name in devices if name != "test-me"]
        pool[platform][excluded] = ["test-me"]
    return pool, migrated


def save(path, data):
    tmp = tempfile.NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False)
    try:
        with tmp:
            json.dump(data, tmp, ensure_ascii=False, indent=2)
            tmp.write("\n")
            tmp.flush()
            os.fsync(tmp.fileno())
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def edit(pool, args):
    physical = pool["android"]["physical"]
    if args.action == "set-physical":
        physical[args.name] = args.serial
    elif args.action == "remove-physical":
        name = args.name or next((k for k, v in physical.items() if v == args.serial), None)
        physical.pop(name, None)
    elif args.action == "set-emulators":
        names, _ = POOL_KEYS[args.platform]
        pool[args.platform][names] = [x.strip() for x in args.devices.split(",")] if args.devices else []


def configure(args=None):
    root = home()
    path = root / "pool.json"
    action = args.action if args else "get"
    # 先读取 stdin，避免等待管道输入时阻塞其他读写者。
    replacement = read_json(args.file) if action == "set" else None
    migrated = False
    # replace 会更换 inode，读改写全程锁定独立且固定的文件。
    with (root / ".pool.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        exists = path.exists()
        if action == "set":
            pool = replacement
        elif action == "sync-from-orca":
            pool, migrated = from_orca(args.orca_config)
        else:
            if exists:
                pool = read_json(path)
            else:
                pool, migrated = from_orca(initial=True)
            validate(pool)
            if action != "get":
                edit(pool, args)
        if not exists or action != "get":
            validate(pool)
            save(path, pool)
    return {"pool": pool, "path": str(path), "migrated": migrated}
