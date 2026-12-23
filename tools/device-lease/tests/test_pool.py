import io
import json
from unittest.mock import patch

if __package__:
    from .support import CliTest
else:
    from support import CliTest


class PoolTest(CliTest):
    def test_migrate_once_and_explicit_sync(self):
        original = self.config.read_bytes()
        result = self.cli("pool", "get", "--json")
        self.assertTrue(result["migrated"])
        self.assertEqual(result["path"], str(self.home / "pool.json"))
        self.assertEqual(result["pool"], {
            "schemaVersion": 1,
            "android": {"physical": {"黑鲨一": "usb1", "黑鲨二": "usb2"},
                        "emulators": ["test1", "test2"], "excludedEmulators": ["test-me"]},
            "ios": {"simulators": ["ios-test1", "ios-test2"], "excludedSimulators": ["test-me"]},
        })
        self.assertEqual(self.config.read_bytes(), original)
        self.config.unlink()
        self.assertFalse(self.cli("pool", "get")["migrated"])
        self.assertEqual(self.cli("pool", "get")["pool"], result["pool"])
        self.cli("pool", "sync-from-orca", code=2, error="INVALID_ARGUMENT")
        other = self.root / "alternate.json"
        other.write_text('{"simulatorPool":{"ios":["new"]}}')
        synced = self.cli("pool", "sync-from-orca", "--orca-config", str(other))
        self.assertEqual(synced["pool"]["ios"]["simulators"], ["new"])
        self.assertEqual(synced["pool"]["android"]["physical"], {})

    def test_empty_when_orca_missing_then_edit(self):
        self.config.unlink()
        pool = self.cli("pool", "get")["pool"]
        self.assertEqual(pool["android"]["physical"], {})
        self.assertEqual(pool["android"]["emulators"], [])
        self.assertEqual(pool["ios"]["excludedSimulators"], ["test-me"])
        for name in ("a", "b", "c"):
            self.cli("pool", "set-physical", "--name", name, "--serial", name + "1")
        self.cli("pool", "remove-physical", "--name", "a")
        self.cli("pool", "remove-physical", "--serial", "b1")
        self.cli("pool", "set-emulators", "--platform", "ios", "--devices", "sim1,sim2")
        saved = self.cli("pool", "get")["pool"]
        self.assertEqual(saved["android"]["physical"], {"c": "c1"})
        self.assertEqual(saved["ios"]["simulators"], ["sim1", "sim2"])
        cleared = self.cli("pool", "set-emulators", "--platform", "ios")
        self.assertEqual(cleared["pool"]["ios"]["simulators"], [])

    def test_invalid_migration_does_not_write_pool(self):
        self.config.write_text('{"simulatorPool":{"android":"bad"}}')
        self.cli("pool", "get", code=2, error="INVALID_ARGUMENT")
        self.assertFalse((self.home / "pool.json").exists())

    def test_rejected_edits_leave_original_intact(self):
        self.cli("pool", "get")
        path = self.home / "pool.json"
        original = path.read_bytes()
        self.cli("pool", "set-emulators", "--platform", "android", "--devices", "x,test-me",
                 code=2, error="INVALID_ARGUMENT")
        for replacement in ("{", "null", "{}", '{"schemaVersion":2}',
                            original.decode().replace('"test1"', '"test-me"')):
            with patch("sys.stdin", io.StringIO(replacement)):
                self.cli("pool", "set", "--file", "-", code=2, error="INVALID_ARGUMENT")
        with patch("device_lease.pool.os.replace", side_effect=OSError("替换失败")):
            self.cli("pool", "set-emulators", "--platform", "android", code=1, error="INTERNAL_ERROR")
        self.assertEqual(path.read_bytes(), original)

    def test_file_then_stdin(self):
        data = self.cli("pool", "get")["pool"]
        data["android"]["emulators"] = ["third", "first"]
        path = self.root / "import.json"
        path.write_text(json.dumps(data))
        self.cli("pool", "set", "--file", str(path))
        self.assertEqual(self.cli("pool", "get")["pool"]["android"]["emulators"], ["third", "first"])
        data["ios"]["simulators"] = []
        with patch("sys.stdin", io.StringIO(json.dumps(data))):
            self.cli("pool", "set", "--file", "-")
        self.assertEqual(self.cli("pool", "get")["pool"]["ios"]["simulators"], [])
