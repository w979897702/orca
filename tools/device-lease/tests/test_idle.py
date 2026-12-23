"""所有宿主、设备和 launchctl 调用均由本地假数据接管。"""

from dataclasses import replace
import errno
import json
import os
from pathlib import Path
import plistlib
import signal
import sqlite3
import subprocess
from unittest.mock import call, patch

if __package__:
    from .support import DeviceTest
else:
    from support import DeviceTest

from device_lease.idle import start_shutdown
from device_lease.idle_signals import Instance, user_idle_ms
from device_lease.models import Candidate
from device_lease.store import transaction

IOS = "ABCDEF01-0123-4567-8901-012345678901"
MANUAL = "ABCDEF02-0123-4567-8901-012345678902"
AVD = "emulator-5554"
OTHER = "emulator-5556"
FRONT = '"Finder" ASN:0x0-0x1: (in front)\n bundleID="com.apple.finder"\n pid = 99'
QEMU = "/sdk/qemu/darwin-aarch64/qemu-system-aarch64"
LABEL = "local.device-lease.idle-shutdown"


class IdleTest(DeviceTest):
    def mock(self, name, **kwargs):
        item = patch(name, **kwargs)
        self.addCleanup(item.stop)
        return item.start()

    def setUp(self):
        super().setUp()
        home = patch.dict(os.environ, HOME=str(self.root))
        home.start()
        self.addCleanup(home.stop)
        self.mock("sys.platform", new="darwin")
        self.popen = self.mock("subprocess.Popen")
        self.popen.return_value.communicate.return_value = ("OK", "")
        self.popen.return_value.returncode = 0
        self.kill = self.mock("os.kill", side_effect=self.signal)
        self.mock("time.time_ns", side_effect=lambda: self.now * 10**9)
        self.now = 10000
        self.state = self.home / "idle-state.json"
        self.ios[1]["udid"] = IOS
        self.ios[2]["udid"] = MANUAL
        self.ps = [
            f"101 1 4004 launchd_sim /CoreSimulator/Devices/{IOS}/data/var/run/launchd_bootstrap.plist",
            f"102 1 4004 /usr/libexec/launchd_sim /CoreSimulator/Devices/{MANUAL}/data/bootstrap.plist",
            f"201 1 4004 {QEMU} -avd test1 -port 5554",
            f"202 1 4004 {QEMU} -avd test-me",
        ]
        self.executables = {}
        self.front = FRONT
        self.forwards = ""
        self.power = "mLastUserActivityTime=100 (3999900 ms ago)\nmLastUserActivityTimeNoChangeLights=0"
        self.commands = []
        self.loaded = False
        self.launch_info = "state = running"
        self.before_front = None

    def signal(self, pid, sig):
        if sig == 0:
            raise OSError(errno.ESRCH, "进程已结束")
        self.assertEqual(sig, signal.SIGTERM)

    def fake_sdk(self, command, **kwargs):
        self.commands.append(command)
        if command == ["/bin/ps", "-axo", "pid=,ppid=,flags=,args="]:
            output = "\n".join(self.ps)
        elif command == ["/bin/ps", "-axo", "pid=,comm="]:
            lines = []
            for row in self.ps:
                pid, _, _, name, *_ = row.split()
                lines.append(f"{pid} {self.executables.get(pid, name)}")
            output = "\n".join(lines)
        elif command == ["/usr/bin/lsappinfo", "front"]:
            if self.before_front:
                self.before_front()
            output = "ASN:0x0-0x1:\n"
        elif command == ["/usr/bin/lsappinfo", "info", "-only", "name,bundleid,pid", "ASN:0x0-0x1:"]:
            output = self.front
        elif command[1] == "-s" and command[3:] == ["forward", "--list"]:
            output = self.forwards
        elif command[1] == "-s" and command[3:] == ["shell", "dumpsys", "power"]:
            output = self.power
        elif command[0] == "/bin/launchctl":
            if command[1] == "print":
                return subprocess.CompletedProcess(command, 0 if self.loaded else 113,
                                                   stdout=self.launch_info if self.loaded else "")
            self.loaded = command[1] == "bootstrap"
            output = ""
        else:
            return super().fake_sdk(command, **kwargs)
        return subprocess.CompletedProcess(command, 0, stdout=output)

    def sweep(self, *args):
        result = self.cli("idle", "sweep", *args, "--json")
        return {(r["platform"], r["device"]): r for r in result["devices"]}

    def read(self, key):
        return json.loads(self.state.read_text())[key]

    def test_thresholds_first_seen_preview_and_process_restart(self):
        rows = self.sweep("--dry-run")
        self.assertFalse(self.home.exists())
        self.assertEqual(len(rows), 4)
        for (_, name), r in rows.items():
            self.assertEqual((r["group"], r["thresholdSeconds"]),
                             ("manual", 3600) if name == "test-me" else ("pool", 1800))
            self.assertEqual((r["action"], r["idleSeconds"]), ("waiting", 0))
        self.sweep()
        original = self.state.read_bytes()
        self.now += 1800
        for (_, name), r in self.sweep("--dry-run").items():
            self.assertEqual(r["action"], "waiting" if name == "test-me" else "would_shutdown")
        self.now += 1800
        self.assertTrue(all(r["action"] == "would_shutdown" for r in self.sweep("--dry-run").values()))
        self.assertEqual(self.state.read_bytes(), original)
        self.ps[2] = self.ps[2].replace("201 ", "301 ")
        self.ios[1]["state"] = "Shutdown"
        rows = self.sweep("--pool-idle-minutes", "31", "--manual-idle-minutes", "61")
        self.assertEqual(rows["android", "test1"]["idleSeconds"], 0)
        self.assertNotIn("ios:" + IOS, json.loads(self.state.read_text()))
        self.popen.assert_not_called()
        self.kill.assert_not_called()

    def test_physical_and_invalid_serial_never_targeted(self):
        self.orca["blackSharkDevices"]["黑鲨三"] = AVD
        self.write_config()
        self.android.extend(["emulator-42abc device", "emulator-5558 device usb:3"])
        self.sweep()
        self.now += 1800
        rows = self.sweep()
        self.assertEqual(rows["android", "test1"]["action"], "skipped")
        self.assertTrue(all(r["kind"] != "usb" for r in rows.values()))
        self.assertEqual({cmd[2] for cmd in self.commands if cmd[1] == "-s"}, {OTHER})
        pool = self.cli("pool", "get")["pool"]
        d = Candidate("android", "test1", "test1", "emulator", OTHER, "device", True)
        for invalid in [replace(d, kind="usb"), replace(d, runtime_serial=AVD),
                        replace(d, device="黑鲨三", selector="黑鲨三"),
                        *[replace(d, runtime_serial=s) for s in ("usb1", "emulator-1a", "emulator-1\n",
                                                                 "emulator-１２", "", None)]]:
            for status in ("device", "offline"):
                with self.assertRaises(ValueError):
                    start_shutdown(Instance(replace(invalid, state=status), 201), pool)
        self.kill.assert_not_called()
        self.assertTrue(all(cmd.args[0][0] == "/usr/bin/xcrun" for cmd in self.popen.call_args_list))

    def test_lease_and_release_between_sweeps(self):
        self.sweep()
        self.now += 1700
        lease = self.take("--selector", "test1")["lease"]
        row = self.sweep()["android", "test1"]
        self.assertEqual((row["reasons"], row["leasedBy"]), (["lease"], "one"))
        self.assertIsNone(self.read("android:test1")["idle_since_at"])
        self.cli("release", "--lease-id", lease["leaseId"])
        self.sweep()
        self.now += 1799
        self.take("--selector", "test1")
        self.cli("reclaim", "--selector", "test1", "--force")
        self.assertEqual(self.read("android:test1")["last_released_at"], self.now * 1000)
        self.now += 2
        self.assertEqual(self.sweep()["android", "test1"]["idleSeconds"], 0)
        self.assertIsNone(self.read("ios:" + IOS)["idle_since_at"])

    def test_preview_does_not_prune_and_actual_sweep_handles_expired_and_dead(self):
        self.sweep()
        self.take("--selector", "test1", "--ttl", "30")
        self.take("--selector", IOS, "--pid", "987", platform="ios")
        self.now += 31
        preview = self.sweep("--dry-run")
        self.assertIn("released", preview["android", "test1"]["reasons"])
        self.assertIn("released", preview["ios", "ios-test1"]["reasons"])
        actual = self.sweep()
        self.assertEqual(actual, preview)
        self.assertEqual(self.cli("list")["pruned"], [])
        for key in ("android:test1", "ios:" + IOS):
            self.assertEqual(self.read(key)["last_released_at"], self.now * 1000)

    def test_preview_sets_busy_timeout_independently_of_driver_default(self):
        self.sweep()
        connect = sqlite3.connect
        with patch("sqlite3.connect", side_effect=lambda *a, **kw: connect(*a, timeout=0, **kw)):
            with transaction(self.home, preview=True) as store:
                self.assertEqual(store.db.execute("PRAGMA busy_timeout").fetchone()[0], 5000)

    def test_frontmost_application_and_exact_qemu_pid(self):
        self.sweep()
        self.now += 10
        for bundle in ("com.apple.dt.Devices", "com.apple.iphonesimulator", "com.apple.dt.Xcode",
                       "com.google.android.studio", "scrcpy"):
            self.front = f'"{bundle}" ASN:0x0-0x1:\n bundleID="{bundle}"\n pid = 78'
            for (platform, _), row in self.sweep().items():
                self.assertEqual(row["action"] == "active", bundle.startswith("com.apple") == (platform == "ios"))
        self.front = '"qemu-system-aarch64" ASN:0x0-0x1:\n pid = 202'
        rows = self.sweep()
        self.assertEqual(rows["android", "test1"]["action"], "waiting")
        self.assertEqual(rows["android", "test-me"]["action"], "active")
        self.assertIsNone(self.read("android:test-me")["idle_since_at"])
        self.front = ""
        self.assertTrue(all(r["action"] == "skipped" for r in self.sweep().values()))

    def test_debugger_traced_flag_and_jdwp_forward_are_scoped(self):
        self.sweep()
        self.now += 20
        self.ps.extend([f"303 1 4004 /usr/bin/xcodebuild -destination id={IOS}",
                        "304 102 4804 /Apps/MyApp", "305 1 4004 adb -s emulator-55540 logcat",
                        "306 1 4004 gradle test -Pavd=test10", "307 1 4004 scrcpy -s emulator-5556"])
        self.forwards = f"usb2 tcp:8888 jdwp:100\n{OTHER} tcp:8000 jdwp:123"
        rows = self.sweep()
        self.assertEqual(rows["ios", "test-me"]["reasons"], ["P_TRACED"])
        self.assertEqual(rows["ios", "ios-test1"]["reasons"], ["process:xcodebuild"])
        self.assertEqual(rows["android", "test-me"]["reasons"], ["process:scrcpy", "jdwp"])
        self.assertEqual(rows["android", "test1"]["reasons"], [])
        self.ps.extend(["501 1 4004 /bin/gradle test -Pavd=test1", "502 1 4004 /bin/adb -s emulator-5554"])
        self.assertEqual(self.sweep()["android", "test1"]["reasons"], ["process:gradle", "process:adb"])
        for key in ("android:test1", "android:test-me", "ios:" + MANUAL, "ios:" + IOS):
            self.assertIsNone(self.read(key)["idle_since_at"])

    def test_process_paths_with_spaces_preserve_tool_name_and_target(self):
        self.executables = {
            "201": "/Users/test me/Android SDK/qemu-system-aarch64",
            "310": "/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java",
            "311": "/Applications/Xcode 16.app/Contents/Developer/usr/bin/xcodebuild",
            "312": "/Users/test1/Android SDK/platform-tools/adb",
        }
        self.ps[2] = self.ps[2].replace(QEMU, self.executables["201"])
        self.ps.extend([
            f"310 1 4004 {self.executables['310']} org.gradle.launcher.GradleMain -Pavd=test1",
            f"311 1 4004 {self.executables['311']} -destination id={IOS}",
            f"312 1 4004 {self.executables['312']} -s {OTHER} logcat",
        ])
        rows = self.sweep()
        self.assertEqual(rows["ios", "ios-test1"]["reasons"], ["process:xcodebuild"])
        self.assertEqual(rows["ios", "test-me"]["reasons"], [])
        self.assertEqual(rows["android", "test1"]["reasons"], ["process:java"])
        self.assertEqual(rows["android", "test-me"]["reasons"], ["process:adb"])

    def test_power_group_idle_time_and_fresh_activity(self):
        self.assertEqual(user_idle_ms("lastUserActivityTime=0 (452568 ms ago)"), (452568, 0))
        self.assertEqual(user_idle_ms("mLastWakeTime=50 (950 ms ago)\nmLastUserActivityTime=999"), (1, 999))
        self.assertEqual(user_idle_ms("now=321\nmLastUserActivityTime=300"), (21, 300))
        self.assertEqual(user_idle_ms("uptimeMillis=5\nmLastWakeTime=0 (50 ms ago)\n"
                                      "lastUserActivityTimeNoChangeLights=900 (122 ms ago)\n"
                                      "lastUserActivityTime=600 (300 ms ago)"), (122, 900))
        self.sweep()
        self.commands.clear()
        self.now += 500
        self.power = "uptimeMillis=4000000\nmLastUserActivityTime=2000000\nmLastUserActivityTimeNoChangeLights=2200000"
        rows = self.sweep()
        self.assertEqual(rows["android", "test-me"]["reasons"], ["user_activity"])
        self.assertEqual(rows["android", "test1"]["action"], "waiting")
        self.assertCountEqual([c[-1] for c in self.commands if c[0] == "/bin/ps"],
                              ["pid=,ppid=,flags=,args=", "pid=,comm="])
        self.assertEqual(sum(c[-2:] == ["dumpsys", "power"] for c in self.commands), 2)
        self.power = "mLastUserActivityTime=3999999 (1 ms ago)"
        self.assertEqual(self.sweep()["android", "test1"]["idleSeconds"], 0)
        self.assertEqual(self.read("android:test1")["last_active_at"], self.now * 1000)
        self.power = "Permission Denial"
        self.assertEqual(self.sweep()["android", "test1"]["action"], "skipped")

    def test_one_touch_expires_at_30_and_60_minutes_including_sampling_delay(self):
        self.ios = []
        self.sweep()
        touch = self.now + 60

        def after(seconds):
            self.now = touch + seconds
            self.power = f"mLastUserActivityTime=4060000 ({seconds * 1000} ms ago)"
            return self.sweep()

        for row in after(30).values():
            self.assertEqual(row["reasons"], ["user_activity"])
        for seconds in (120, 900, 1799):
            for row in after(seconds).values():
                self.assertEqual((row["action"], row["idleSeconds"]), ("waiting", seconds))
        record = self.read("android:test1")
        self.assertEqual(record["idle_since_at"], touch * 1000)
        self.assertEqual(record["last_activity_stamp"], 4060000)
        self.assertEqual(record["last_active_at"], (touch + 30) * 1000)
        self.popen.assert_not_called()
        rows = after(1800)
        self.assertEqual(rows["android", "test1"]["action"], "shutdown")
        self.assertEqual(rows["android", "test-me"]["action"], "waiting")
        self.assertEqual(after(3599)["android", "test-me"]["idleSeconds"], 3599)
        self.assertEqual(after(3600)["android", "test-me"]["action"], "shutdown")
        self.assertEqual([c.args[0][1:] for c in self.popen.call_args_list],
                         [["-s", AVD, "emu", "kill"], ["-s", OTHER, "emu", "kill"]])

    def test_device_age_caps_host_time_and_stamp_regression_restarts_grace(self):
        self.ios = []
        self.power = "mLastUserActivityTime=5000 (0 ms ago)"
        self.sweep()
        self.now += 2000
        self.power = "mLastUserActivityTime=5000 (1799999 ms ago)"
        row = self.sweep()["android", "test1"]
        self.assertEqual((row["action"], row["idleSeconds"]), ("waiting", 1799))
        self.power = "mLastUserActivityTime=1000 (1800000 ms ago)"
        row = self.sweep()["android", "test1"]
        self.assertEqual((row["action"], row["idleSeconds"]), ("waiting", 0))
        self.popen.assert_not_called()

    def test_touch_between_sample_and_shutdown_vetoes_confirmation(self):
        self.ios = []
        self.sweep()
        self.now += 1800
        self.before_front = lambda: setattr(self, "power", "lastUserActivityTime=5800000 (0 ms ago)")
        row = self.sweep()["android", "test1"]
        self.assertEqual((row["action"], row["reasons"]), ("active", ["user_activity"]))
        self.assertEqual(self.read("android:test1")["last_activity_stamp"], 5800000)
        self.popen.assert_not_called()
        self.kill.assert_not_called()

    def test_last_moment_lease_and_front_change_stop_shutdown(self):
        self.sweep()
        self.now += 1800
        count = 0

        def race():
            nonlocal count
            count += 1
            if count == 2:
                self.take("--selector", IOS, platform="ios")
            if count == 3:
                self.front = '"qemu-system-aarch64" ASN:0x0-0x1:\n pid = 201'

        self.before_front = race
        rows = self.sweep()
        self.assertEqual(rows["ios", "ios-test1"]["reasons"], ["lease"])
        self.assertEqual(rows["android", "test1"]["action"], "active")
        self.assertIsNone(self.read("android:test1")["idle_since_at"])
        self.popen.assert_not_called()
        self.kill.assert_not_called()

    def test_reassigned_serial_at_confirmation(self):
        self.ios = []
        self.sweep()
        self.now += 1800
        self.before_front = lambda: self.running.update({AVD: "test2"})
        rows = self.sweep()
        self.assertEqual(rows["android", "test1"]["reasons"], ["instance_changed"])
        self.popen.assert_not_called()
        self.kill.assert_not_called()

    def test_shutdown_commands_wait_for_quickboot_and_only_target_offline_host(self):
        self.android[-1] = f"{OTHER} offline"
        self.ps.append(f"203 1 4004 {QEMU} -avd test-me-extra -port 5558")
        self.ps.append(f"204 1 4004 /bin/sh -c {QEMU} -avd test-me")
        self.sweep()
        self.now += 3600
        with patch("device_lease.idle.dead", side_effect=[False, True, True]) as dead, \
                patch("time.sleep"):
            rows = self.sweep()
        self.assertEqual(rows["android", "test-me"]["state"], "offline")
        self.assertEqual(rows["android", "test-me"]["action"], "shutdown")
        self.assertEqual(rows["android", "test1"]["action"], "shutdown")
        self.assertEqual(dead.call_count, 3)
        self.assertEqual(dead.call_args_list[0], dead.call_args_list[1])
        self.assertCountEqual(dead.call_args_list[1:], [call(201), call(202)])
        self.kill.assert_called_once_with(202, signal.SIGTERM)
        commands = [c.args[0] for c in self.popen.call_args_list]
        self.assertIn(["/usr/bin/xcrun", "simctl", "shutdown", IOS], commands)
        self.assertIn(["/usr/bin/xcrun", "simctl", "shutdown", MANUAL], commands)
        self.assertEqual([c[1:] for c in commands if c[1] == "-s"], [["-s", AVD, "emu", "kill"]])
        self.assertEqual(len(commands), 3)

    def test_offline_timeout_never_escalates_or_signals_a_duplicate(self):
        self.ios = []
        self.android[-2] = f"{AVD} offline"
        self.sweep()
        self.now += 1800
        with patch("device_lease.idle.dead", return_value=False), \
                patch("device_lease.idle.time") as clock:
            clock.monotonic.side_effect = [1, 26]
            row = self.sweep()["android", "test1"]
        self.assertEqual(row["action"], "error")
        self.assertIn("25 秒", row["detail"])
        self.kill.assert_called_once_with(201, signal.SIGTERM)
        self.ps.append(f"333 1 4004 {QEMU} -avd test1")
        self.assertEqual(self.sweep()["android", "test1"]["action"], "skipped")
        self.popen.assert_not_called()

    def test_unknown_online_name_cannot_be_mistaken_for_offline_avd(self):
        self.ios = []
        self.ps = [f"201 1 4004 {QEMU} -avd test1"]
        self.android = [f"{AVD} device", f"{OTHER} offline"]
        self.running = {}
        self.sweep()
        self.now += 3600
        self.assertEqual(self.sweep()["android", "test1"]["action"], "skipped")
        self.popen.assert_not_called()
        self.kill.assert_not_called()

    def test_simctl_timeout_only_terminates_original_shutting_down_launchd(self):
        self.android = []
        self.ps = self.ps[:2]
        self.sweep()
        self.now += 1800

        def timeout(**kwargs):
            if kwargs["timeout"] == 20:
                self.ios[1]["state"] = "Shutting Down"
                raise subprocess.TimeoutExpired("simctl", 20)
            return "", ""

        self.popen.return_value.communicate.side_effect = timeout
        row = self.sweep()["ios", "ios-test1"]
        self.assertEqual(row["action"], "shutdown")
        self.assertIn("SIGTERM", row["detail"])
        self.assertIn(IOS, row["detail"])
        self.kill.assert_called_once_with(101, signal.SIGTERM)
        self.popen.return_value.kill.assert_not_called()

    def test_stuck_clients_are_reaped_without_killing_simulators(self):
        self.sweep()
        self.now += 1800
        client = self.popen.return_value
        client.communicate.side_effect = subprocess.TimeoutExpired("client", 2)
        rows = self.sweep()
        self.assertEqual(rows["ios", "ios-test1"]["action"], "error")
        self.assertEqual(rows["android", "test1"]["action"], "error")
        self.assertEqual(client.communicate.call_args_list, [
            call(timeout=20), call(timeout=2), call(timeout=5), call(timeout=2)])
        self.assertEqual(client.terminate.call_count, 2)
        self.assertEqual(client.kill.call_count, 2)
        self.assertEqual(client.wait.call_count, 2)
        self.kill.assert_not_called()

    def test_simctl_timeout_does_not_target_booted_device(self):
        self.android = []
        self.ps = self.ps[:2]
        self.sweep()
        self.now += 1800
        self.popen.return_value.communicate.side_effect = [subprocess.TimeoutExpired("simctl", 20), ("", "")]
        self.assertEqual(self.sweep()["ios", "ios-test1"]["action"], "error")
        self.kill.assert_not_called()

    def test_atomic_state_and_damaged_state_do_not_break_release(self):
        self.sweep()
        self.assertTrue((self.home / ".idle.lock").is_file())
        before = self.state.read_bytes()
        self.now += 5
        with patch("os.replace", side_effect=OSError("原子替换失败")) as write:
            self.cli("idle", "sweep", code=1, error="INTERNAL_ERROR")
        temp, path = write.call_args.args
        self.assertEqual(Path(temp).parent, self.home.resolve())
        self.assertFalse(Path(temp).exists())
        self.assertEqual(path, self.state.resolve())
        self.assertEqual(self.state.read_bytes(), before)
        self.take("--selector", "test1")
        self.state.write_text("{")
        with patch("sys.stderr"):
            self.assertEqual(len(self.cli("release", "--owner", "one")["released"]), 1)
        self.cli("idle", "sweep", code=1, error="INTERNAL_ERROR")
        self.popen.assert_not_called()

    def test_launch_agent_plist_status_reinstall_and_removal(self):
        initial = self.cli("idle", "status")
        self.assertFalse(initial["launchAgent"]["installed"])
        self.assertIsNone(initial["launchAgent"]["lastExitCode"])
        self.assertFalse(self.home.exists())
        result = self.cli("idle", "install")
        path = self.root / "Library/LaunchAgents" / f"{LABEL}.plist"
        config = plistlib.loads(path.read_bytes())
        runtime = self.home.resolve() / "runtime"
        entry = runtime / "device-lease"
        self.assertEqual(config["Label"], LABEL)
        self.assertEqual(config["ProcessType"], "Background")
        self.assertTrue(config["RunAtLoad"])
        self.assertEqual(config["StartInterval"], 120)
        self.assertEqual(config["ProgramArguments"],
                         ["/usr/bin/python3", str(entry), "idle", "sweep", "--pool-idle-minutes", "30",
                          "--manual-idle-minutes", "60", "--json"])
        self.assertEqual(config["StandardOutPath"], str(self.home.resolve() / "idle-shutdown.log"))
        self.assertEqual(config["StandardErrorPath"], config["StandardOutPath"])
        self.assertTrue(result["launchAgent"]["running"])
        source = Path(__file__).resolve().parents[1]
        self.assertFalse(entry.samefile(source / "device-lease"))
        self.assertTrue(os.access(entry, os.X_OK))
        self.assertEqual(entry.read_bytes(), (source / "device-lease").read_bytes())
        self.assertEqual({p.name for p in runtime.iterdir()}, {"device-lease", "device_lease"})
        package = runtime / "device_lease"
        modules = list((source / "device_lease").glob("*.py"))
        self.assertEqual({p.name for p in package.iterdir()}, {p.name for p in modules})
        for module in modules:
            self.assertFalse((package / module.name).samefile(module))
            self.assertEqual((package / module.name).read_bytes(), module.read_bytes())
        (package / "obsolete.py").touch()
        (package / "__pycache__").mkdir()
        (package / "cli.py").write_text("旧版本")
        self.cli("idle", "install", "--interval-seconds", "50", "--pool-idle-minutes", "9",
                 "--manual-idle-minutes", "15")
        self.assertFalse((package / "obsolete.py").exists())
        self.assertFalse((package / "__pycache__").exists())
        self.assertEqual((package / "cli.py").read_bytes(), (source / "device_lease/cli.py").read_bytes())
        config = plistlib.loads(path.read_bytes())
        self.assertEqual(config["StartInterval"], 50)
        self.assertEqual(config["ProgramArguments"][4:8], ["--pool-idle-minutes", "9", "--manual-idle-minutes", "15"])
        self.assertTrue(self.cli("idle", "status")["launchAgent"]["loaded"])
        self.assertFalse(self.cli("idle", "uninstall")["launchAgent"]["loaded"])
        self.assertFalse(path.exists())
        self.assertFalse(runtime.exists())
        self.assertEqual([cmd[1] for cmd in self.commands if cmd[1] != "print"],
                         ["bootstrap", "bootout", "bootstrap", "bootout"])

    def test_runtime_publish_failure_restores_previous_copy(self):
        self.cli("idle", "install")
        runtime = self.home.resolve() / "runtime"
        marker = runtime / "previous-version"
        marker.touch()
        replace_file = os.replace

        def fail_publish(src, dst):
            if Path(dst) == runtime and not (Path(src) / marker.name).exists():
                raise OSError("发布副本失败")
            return replace_file(src, dst)

        with patch("os.replace", side_effect=fail_publish):
            self.cli("idle", "install", code=1, error="INTERNAL_ERROR")
        self.assertTrue(marker.exists())
        self.assertTrue((runtime / "device-lease").is_file())
        self.assertFalse(self.loaded)
        self.assertEqual(list(self.home.glob(".idle-runtime-*")), [])

    def test_launch_agent_last_exit_code(self):
        self.loaded = True
        for raw, expected in (("2", 2), ("0", 0), ("-15", -15), ("(never exited)", None)):
            with self.subTest(raw=raw):
                self.launch_info = f"state = not running\n\tlast exit code = {raw}\n\truns = 5\n"
                status = self.cli("idle", "status")["launchAgent"]
                self.assertFalse(status["running"])
                self.assertEqual(status["lastExitCode"], expected)
        self.launch_info = "state = running"
        self.assertIsNone(self.cli("idle", "status")["launchAgent"]["lastExitCode"])

    def test_log_bound_and_threshold_validation(self):
        self.home.mkdir()
        log = self.home / "idle-shutdown.log"
        log.write_bytes(b"." * 4194304)
        self.sweep("--dry-run")
        self.assertEqual(log.stat().st_size, 4194304)
        self.sweep()
        self.assertEqual(log.stat().st_size, 0)
        self.now += 4000
        self.cli("idle", "install")
        self.assertTrue(all(r["action"] == "waiting" for r in self.sweep().values()))
        self.popen.assert_not_called()
        for flag in ("--pool-idle-minutes", "--manual-idle-minutes", "--interval-seconds"):
            self.cli("idle", "install", flag, "0", code=2, error="INVALID_ARGUMENT")
