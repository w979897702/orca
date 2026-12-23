import errno
import os
import uuid
from unittest.mock import patch

if __package__:
    from .support import DeviceTest
else:
    from support import DeviceTest


class LeaseTest(DeviceTest):
    def test_ttl_boundaries_and_cleanup_before_rejected_request(self):
        with patch("device_lease.store.time.time_ns", return_value=1_000_000_000) as clock:
            work = self.take("--source", "orca-work", "--work-id", "W")["lease"]
            plain = self.take()["lease"]
            short = self.take("--ttl", "30", owner="short")["lease"]
            self.assertEqual((work["createdAt"], work["expiresAt"]), (1000, 10801000))
            self.assertEqual(plain["expiresAt"], 1801000)
            self.assertEqual(short["expiresAt"], 31000)
            clock.return_value = 31_000_000_000
            failed = self.cli("renew", "--lease-id", short["leaseId"], code=6, error="LEASE_NOT_FOUND")
            self.assertFalse(failed["ok"])
            self.assertEqual(self.cli("list")["pruned"], [])
            clock.return_value = 1801000 * 1_000_000
            status = self.cli("status")
            self.assertEqual(status["pruned"], [dict(plain, reason="expired")])
            self.assertEqual(status["leases"], [work])
            clock.return_value = 10801000 * 1_000_000
            self.assertEqual(self.cli("reclaim")["reclaimed"], [dict(work, reason="expired")])

    def test_pid_cleanup_and_permission_denied_is_live(self):
        dead = self.take("--pid", "111")["lease"]
        with patch("device_lease.store.os.kill", side_effect=OSError(errno.EPERM, "无权限")):
            live = self.take("--pid", "222", owner="two")["lease"]

        def probe(pid, signal):
            if signal != 0:
                raise AssertionError(signal)
            raise OSError(errno.ESRCH if pid == 111 else errno.EPERM, "进程探测")

        with patch("device_lease.store.os.kill", side_effect=probe):
            result = self.take(owner="next")
            self.assertEqual(result["pruned"], [dict(dead, reason="dead_pid")])
            self.assertEqual(result["lease"]["selector"], "usb1")
            self.assertEqual(self.cli("status", "--owner", "two")["leases"], [live])

    def test_idempotency_kind_work_and_no_reuse(self):
        first = self.take("--work-id", "A", "--workspace-id", "ws", "--source", "orca-work")["lease"]
        self.assertEqual(uuid.UUID(first["leaseId"]).version, 4)
        again = self.take("--work-id", "A", "--prefer-selector", "usb2", "--label", "new")
        self.assertTrue(again["reused"])
        self.assertEqual(again["lease"]["leaseId"], first["leaseId"])
        self.assertEqual(again["lease"]["source"], "orca-work")
        self.assertEqual(again["lease"]["label"], "new")
        self.assertEqual(again["lease"]["expiresAt"] - again["lease"]["renewedAt"], 10800000)
        self.assertEqual(self.take("--work-id", "A", "--kind", "emulator")["lease"]["selector"], "test1")
        self.assertEqual(self.take("--work-id", "B")["lease"]["selector"], "usb2")
        extra = self.take("--work-id", "A", "--no-reuse")
        self.assertFalse(extra["reused"])
        self.assertEqual(extra["lease"]["selector"], "test2")

    def test_owner_check_and_renew_metadata(self):
        original = self.take()["lease"]
        key = ("--lease-id", original["leaseId"])
        self.cli("renew", *key, "--owner", "two", code=7, error="PERMISSION_DENIED")
        self.cli("release", "--platform", "android", "--selector", "黑鲨一",
                 "--owner", "two", code=7, error="PERMISSION_DENIED")
        self.assertEqual(self.cli("status")["leases"], [original])
        renewal = self.cli("renew", *key, "--owner", "one", "--ttl", "86400",
                           "--pid", str(os.getpid()), "--label", "当前")["lease"]
        self.assertEqual(renewal["expiresAt"] - renewal["renewedAt"], 86400000)
        self.assertEqual(renewal["ownerPid"], os.getpid())
        self.assertEqual(renewal["label"], "当前")
        self.assertEqual(self.cli("release", *key, "--owner", "two", "--force")["released"], [renewal])
        self.assertEqual(self.cli("release", *key)["released"], [])

    def test_filters_and_scoped_bulk_release(self):
        args = ("--work-id", "W", "--workspace-id", "A", "--source", "botmux")
        android = self.take(*args)["lease"]
        ios = self.take(*args, platform="ios")["lease"]
        another = self.take("--workspace-id", "B", owner="other")["lease"]
        result = self.cli("list", *args, "--owner", "one", "--include-candidates")
        self.assertEqual(result["leases"], [android, ios])
        self.assertEqual(result["candidates"]["android"][1]["leasedBy"], "other")
        self.assertEqual(self.cli("release", "--work-id", "W", "--platform", "ios")["released"], [ios])
        self.assertEqual(self.cli("release", "--workspace-id", "A")["released"], [android])
        self.assertEqual(self.cli("release", "--work-id", "W")["released"], [])
        self.assertEqual(self.cli("release", "--owner", "other")["released"], [another])

    def test_reclaim_active_only_if_forced_and_matching(self):
        usb = self.take()["lease"]
        avd = self.take("--selector", "test1")["lease"]
        self.assertEqual(self.cli("reclaim")["reclaimed"], [])
        result = self.cli("reclaim", "--selector", "emulator-5554", "--force")
        self.assertEqual(result["reclaimed"], [dict(avd, reason="forced")])
        self.assertEqual(self.cli("status")["leases"], [usb])

    def test_invalid_inputs_fail_closed(self):
        lease = self.take()["lease"]
        for args in (("release", "--force"), ("release", "--selector", "usb1"),
                     ("release", "--owner", ""), ("release", "--work-id", "A", "--workspace-id", "B"),
                     ("renew", "--lease-id", lease["leaseId"], "--ttl", "86401"),
                     ("acquire", "--platform", "android", "--ttl", "29"),
                     ("acquire", "--platform", "ios", "--kind", "emulator")):
            with self.subTest(args=args):
                self.cli(*args, code=2, error="INVALID_ARGUMENT")
        self.assertEqual(self.cli("status")["leases"], [lease])
