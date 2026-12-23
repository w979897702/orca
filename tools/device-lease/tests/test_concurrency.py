from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
from threading import Barrier

if __package__:
    from .support import CliTest
else:
    from support import CliTest


class ConcurrencyTest(CliTest):
    def setUp(self):
        super().setUp()
        self.orca = {"blackSharkDevices": {"唯一真机": "just-one"}}
        self.write_config()
        sdk = self.root / "sdk"
        for tool, body in (("platform-tools/adb", "echo 'just-one device usb:1'"),
                           ("emulator/emulator", "exit 0")):
            exe = sdk / tool
            exe.parent.mkdir(parents=True)
            exe.write_text("#!/bin/sh\n" + body + "\n")
            exe.chmod(0o755)
        entry = self.root / "device-lease"
        entry.symlink_to(Path(__file__).resolve().parents[1] / "device-lease")
        self.entry = str(entry)
        self.env = {
            "HOME": str(self.root), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
            "ORCA_BACKGROUND_LAUNCH": "1", "ANDROID_SDK_ROOT": str(sdk),
            "DEVICE_LEASE_HOME": os.environ["DEVICE_LEASE_HOME"],
            "DEVICE_LEASE_ORCA_CONFIG": str(self.config),
        }

    def race(self, arguments):
        start = Barrier(len(arguments))

        def invoke(args):
            start.wait(timeout=10)
            process = subprocess.run([self.entry, *args, "--json"], cwd=self.root, env=self.env,
                                     text=True, capture_output=True, timeout=20)
            self.assertEqual(process.stderr, "")
            return process.returncode, json.loads(process.stdout)

        with ThreadPoolExecutor(max_workers=len(arguments)) as executor:
            return list(executor.map(invoke, arguments))

    def test_independent_processes_one_winner(self):
        for explicit, exit_code, error in ((False, 3, "NO_AVAILABLE_DEVICE"), (True, 4, "DEVICE_BUSY")):
            with self.subTest(explicit=explicit):
                args = [["acquire", "--platform", "android", "--owner", f"owner-{i}"] for i in range(8)]
                if explicit:
                    for i, row in enumerate(args):
                        row.extend(["--selector", "唯一真机" if i % 2 else "just-one"])
                results = self.race(args)
                self.assertEqual(sorted(code for code, _ in results), [0] + [exit_code] * 7, results)
                winner = next(data["lease"] for code, data in results if not code)
                self.assertEqual(self.cli("status")["leases"], [winner])
                for code, data in results:
                    if code:
                        self.assertEqual(data["error"]["code"], error)
                        if explicit:
                            self.assertEqual(data["error"]["details"]["lease"], winner)
                        else:
                            self.assertEqual(data["error"]["details"]["leases"], [winner])
                self.cli("release", "--lease-id", winner["leaseId"])

    def test_same_owner_concurrent_reuse(self):
        results = self.race([["acquire", "--platform", "android", "--owner", "shared"]] * 6)
        self.assertTrue(all(code == 0 for code, _ in results), results)
        self.assertEqual(len({r["lease"]["leaseId"] for _, r in results}), 1)
        self.assertEqual(sum(r["reused"] for _, r in results), 5)

    def test_concurrent_pool_updates_are_not_lost(self):
        args = [["pool", "set-physical", "--name", f"device-{i}", "--serial", str(i)] for i in range(6)]
        results = self.race(args)
        self.assertTrue(all(code == 0 for code, _ in results), results)
        physical = self.cli("pool", "get")["pool"]["android"]["physical"]
        self.assertEqual(physical["唯一真机"], "just-one")
        self.assertEqual(set(physical.values()), {"just-one", "0", "1", "2", "3", "4", "5"})
