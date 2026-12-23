"""SQLite 租约事务。外部设备查询须在持写锁前完成。"""

from contextlib import contextmanager, closing
import errno
import os
import sqlite3
import time
import uuid

from .models import LeaseError
from .idle_state import released

SCHEMA = """
CREATE TABLE IF NOT EXISTS leases (
    lease_id TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL,
    device TEXT NOT NULL,
    selector TEXT NOT NULL,
    kind TEXT NOT NULL,
    runtime_serial TEXT,
    source TEXT NOT NULL,
    owner TEXT NOT NULL,
    owner_pid INTEGER,
    work_id TEXT,
    workspace_id TEXT,
    label TEXT,
    created_at INTEGER NOT NULL,
    renewed_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (platform, selector)
)
"""
JSON_NAMES = {
    "lease_id": "leaseId", "runtime_serial": "runtimeSerial", "owner_pid": "ownerPid",
    "work_id": "workId", "workspace_id": "workspaceId", "created_at": "createdAt",
    "renewed_at": "renewedAt", "expires_at": "expiresAt",
}


def enable_wal(db):
    # 多进程首次同时打开空库，journal_mode 升级可能立即返回 SQLITE_BUSY。
    deadline = time.monotonic() + 5
    while True:
        try:
            mode = db.execute("PRAGMA journal_mode=WAL").fetchone()[0]
            if mode != "wal":
                raise sqlite3.OperationalError(f"无法启用 WAL，当前模式为 {mode}")
            return
        except sqlite3.OperationalError as exc:
            if "locked" not in str(exc) or time.monotonic() >= deadline:
                raise
            time.sleep(0.02)


def dead(pid):
    if pid and pid > 0:
        try:
            os.kill(pid, 0)
        except OSError as exc:
            if exc.errno == errno.ESRCH:
                return True
            if exc.errno != errno.EPERM:
                raise
    return False


def expires(now, source, ttl):
    seconds = ttl if ttl is not None else (10800 if source == "orca-work" else 1800)
    return now + seconds * 1000


@contextmanager
def transaction(root, *, preview=False):
    if preview:
        path = root / "leases.db"
        if not path.exists():
            yield Store(None, time.time_ns() // 1_000_000)
            return
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA busy_timeout=5000")
            store = Store(db, time.time_ns() // 1_000_000)
            store.prune(preview=True)
            yield store
        return
    with closing(sqlite3.connect(root / "leases.db", isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=5000")
        enable_wal(db)
        with db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(SCHEMA)
            store = Store(db, time.time_ns() // 1_000_000)
            store.prune()
            try:
                yield store
            except LeaseError:
                # 业务拒绝也要保留本次过期清理，所有业务检查均在写入前完成。
                db.commit()
                raise
            finally:
                if store.removed:
                    released(root, store.removed, store.now)


class Store:
    def __init__(self, db, now):
        self.db = db
        self.now = now
        self.active = []
        self.pruned = []
        self.removed = set()

    def prune(self, *, preview=False):
        for row in self.db.execute("SELECT * FROM leases ORDER BY rowid").fetchall():
            lease = {JSON_NAMES.get(k, k): row[k] for k in row.keys()}
            if lease["expiresAt"] <= self.now:
                reason = "expired"
            elif dead(lease["ownerPid"]):
                reason = "dead_pid"
            else:
                self.active.append(lease)
                continue
            if not preview:
                self.remove(lease)
            self.pruned.append(dict(lease, reason=reason))

    def remove(self, lease):
        self.db.execute("DELETE FROM leases WHERE lease_id=?", (lease["leaseId"],))
        if lease["kind"] in ("simulator", "emulator"):
            self.removed.add(f"{lease['platform']}:{lease['selector']}")

    def create(self, device, args):
        lease = {
            "leaseId": str(uuid.uuid4()), "platform": device.platform,
            "device": device.device, "selector": device.selector, "kind": device.kind,
            "runtimeSerial": device.runtime_serial, "source": args.source,
            "owner": args.owner, "ownerPid": args.pid, "workId": args.work_id,
            "workspaceId": args.workspace_id, "label": args.label,
            "createdAt": self.now, "renewedAt": self.now,
            "expiresAt": expires(self.now, args.source, args.ttl),
        }
        self.db.execute("""
            INSERT INTO leases (lease_id, platform, device, selector, kind, runtime_serial,
                                source, owner, owner_pid, work_id, workspace_id, label,
                                created_at, renewed_at, expires_at)
            VALUES (:leaseId, :platform, :device, :selector, :kind, :runtimeSerial,
                    :source, :owner, :ownerPid, :workId, :workspaceId, :label,
                    :createdAt, :renewedAt, :expiresAt)
        """, lease)
        return lease

    def renew(self, lease, args, device=None):
        updated = dict(lease, renewedAt=self.now, expiresAt=expires(self.now, lease["source"], args.ttl))
        if args.pid is not None:
            updated["ownerPid"] = args.pid
        if args.label is not None:
            updated["label"] = args.label
        if device:
            updated.update(device=device.device, runtimeSerial=device.runtime_serial)
        self.db.execute("""
            UPDATE leases SET renewed_at=:renewedAt, expires_at=:expiresAt, owner_pid=:ownerPid,
                              label=:label, device=:device, runtime_serial=:runtimeSerial
            WHERE lease_id=:leaseId
        """, updated)
        return updated
