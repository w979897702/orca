"""空闲记录与租约分开保存。加锁顺序固定为租约事务、空闲记录。"""

from contextlib import contextmanager
import fcntl
import json
import sys

from .pool import save


@contextmanager
def records(root, *, write=False):
    path = root / "idle-state.json"
    lock = root / ".idle.lock"
    if not write and not lock.exists():
        # 首次只读预览不创建目录或锁文件。原子替换保证读到完整版本。
        yield load(path)
        return
    with lock.open("a" if write else "r") as file:
        fcntl.flock(file, fcntl.LOCK_EX if write else fcntl.LOCK_SH)
        state = load(path)
        yield state
        if write:
            save(path, state)


def load(path):
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    if not isinstance(state, dict) or not all(isinstance(item, dict) for item in state.values()):
        raise ValueError(f"空闲记录格式错误，{path}")
    return state


def advance_timer(record, now, activity, threshold_ms):
    since = record.get("idle_since_at")
    if type(since) is not int or not 0 <= since <= now:
        since = now
    elapsed = now - since
    touched = False
    if activity is not None:
        age_ms, stamp = activity
        last = record.get("last_activity_stamp")
        record["last_activity_stamp"] = stamp
        if type(last) is int and stamp > last:
            # 按实际触控时间重置，不把两次采样之间已空闲的时间再算一遍。
            since = max(since, now - age_ms)
            touched = age_ms < threshold_ms
        elif type(last) is int and stamp < last:
            # 宿主 PID 未变时，设备也可能重启或恢复快照。
            since = now
        elapsed = min(now - since, age_ms)
    record["idle_since_at"] = since
    return elapsed // 1000, touched


def released(root, keys, now):
    # 短租约可能在两次巡检之间完成，释放时同步重置已有计时。
    try:
        if (root / "idle-state.json").exists():
            with records(root, write=True) as state:
                for key in keys:
                    if key in state:
                        state[key].update(idle_since_at=None, last_released_at=now)
    except (OSError, ValueError) as exc:
        print(f"重置模拟器空闲计时失败，{exc}", file=sys.stderr)
