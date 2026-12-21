"""CLI v1 的平台、错误码和候选设备。"""

from dataclasses import dataclass
from typing import Optional

PLATFORMS = ("android", "ios")
SOURCES = ("orca-work", "orca-session", "botmux", "device-manager", "cli")
EXIT_CODES = {
    "INTERNAL_ERROR": 1,
    "INVALID_ARGUMENT": 2,
    "NO_AVAILABLE_DEVICE": 3,
    "DEVICE_BUSY": 4,
    "DEVICE_NOT_FOUND": 5,
    "LEASE_NOT_FOUND": 6,
    "PERMISSION_DENIED": 7,
}


class LeaseError(Exception):
    def __init__(self, code, message, **details):
        super().__init__(message)
        self.code = code
        self.details = details


def invalid(message):
    raise LeaseError("INVALID_ARGUMENT", message)


@dataclass(frozen=True)
class Candidate:
    platform: str
    device: str
    selector: str
    kind: str
    runtime_serial: Optional[str]
    state: str
    in_pool: bool
    excluded: bool = False

    @property
    def online(self):
        return self.state in ("device", "Booted")

    @property
    def available(self):
        return self.online or self.state == "Shutdown"

    def as_json(self, owner=None):
        return {
            "platform": self.platform,
            "device": self.device,
            "selector": self.selector,
            "kind": self.kind,
            "runtimeSerial": self.runtime_serial,
            "state": self.state,
            "inPool": self.in_pool,
            "leasedBy": owner,
        }
