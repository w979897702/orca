import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

# 从仓库根目录用 unittest discover -s .../tests 时，只有 tests 在导入路径里。
if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from device_lease.cli import main


class CliTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root / "state"
        self.config = self.root / "local-config.json"
        env = patch.dict(os.environ, DEVICE_LEASE_HOME=str(self.home),
                         DEVICE_LEASE_ORCA_CONFIG=str(self.config))
        env.start()
        self.addCleanup(env.stop)
        self.orca = {
            "blackSharkDevices": {"黑鲨一": "usb1", "黑鲨二": "usb2"},
            "simulatorPool": {"android": ["test1", "test-me", "test2"],
                              "ios": ["ios-test1", "ios-test2", "test-me"]},
            "favoriteDevices": ["test2"],
            "simulatorColors": {"test1": "red"},
        }
        self.write_config()

    def write_config(self):
        self.config.write_text(json.dumps(self.orca), encoding="utf-8")

    def cli(self, *args, code=0, error=None):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            result = main(list(args))
        data = json.loads(out.getvalue())
        self.assertEqual(result, code, data)
        self.assertEqual(data["ok"], code == 0, data)
        if error:
            self.assertEqual(data["error"]["code"], error)
            self.assertIsInstance(data["error"]["details"], dict)
        return data


class DeviceTest(CliTest):
    def setUp(self):
        super().setUp()
        self.android = ["usb2 device usb:2", "usb1 device usb:1", "unlisted device usb:3",
                        "emulator-5554 device", "emulator-5556 device"]
        self.avds = ["test2", "test-me", "test1", "outside"]
        self.running = {"emulator-5554": "test1", "emulator-5556": "test-me"}
        self.ios = [
            {"name": "ios-test2", "udid": "ID2", "state": "Shutdown"},
            {"name": "ios-test1", "udid": "ID1", "state": "Booted"},
            {"name": "test-me", "udid": "ID3", "state": "Booted"},
        ]
        commands = patch("device_lease.discovery.subprocess.run", side_effect=self.fake_sdk)
        commands.start()
        self.addCleanup(commands.stop)

    def fake_sdk(self, command, **kwargs):
        if command[1:] == ["devices", "-l"]:
            output = "List of devices attached\n" + "\n".join(self.android)
        elif command[1:] == ["-list-avds"]:
            output = "\n".join(self.avds)
        elif command[1] == "-s" and command[3:] == ["emu", "avd", "name"]:
            if command[2] not in self.running:
                raise subprocess.CalledProcessError(1, command, stderr="offline")
            output = self.running[command[2]] + "\r\nOK\r\n"
        elif command == ["/usr/bin/xcrun", "simctl", "list", "devices", "available", "--json"]:
            output = json.dumps({"devices": {"com.apple.CoreSimulator.SimRuntime.iOS-26-5": self.ios}})
        else:
            raise AssertionError(command)
        return subprocess.CompletedProcess(command, 0, stdout=output)

    def take(self, *args, platform="android", owner="one", **kwargs):
        return self.cli("acquire", "--platform", platform, "--owner", owner, *args, **kwargs)
