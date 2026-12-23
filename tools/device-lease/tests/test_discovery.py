if __package__:
    from .support import DeviceTest
else:
    from support import DeviceTest


class DiscoveryTest(DeviceTest):
    def test_pool_order_and_exclusions(self):
        result = self.cli("status", "--include-candidates")
        android = result["candidates"]["android"]
        self.assertEqual([c["selector"] for c in android if c["inPool"]],
                         ["usb1", "usb2", "test1", "test2"])
        self.assertEqual([c["selector"] for c in result["candidates"]["ios"]], ["ID1", "ID2"])
        self.assertNotIn("test-me", [c["device"] for c in android])
        self.assertEqual(self.take()["lease"]["selector"], "usb1")
        self.assertEqual(self.take("--selector", "unlisted")["lease"]["device"], "unlisted")
        for platform, value in [("android", "test-me"), ("android", "emulator-5556"), ("ios", "ID3")]:
            self.take("--selector", value, platform=platform, code=2, error="INVALID_ARGUMENT")
        allowed = self.take("--allow-excluded", "--selector", "emulator-5556")
        self.assertEqual(allowed["lease"]["selector"], "test-me")

    def test_skip_offline_failed_and_duplicate_avd_without_early_return(self):
        self.android = ["emulator-5500 offline", "emulator-5502 device", "emulator-5554 device",
                        "emulator-5558 device", "emulator-5560 device"]
        self.running.update({"emulator-5558": "test1", "emulator-5560": "test2"})
        result = self.cli("list", "--platform", "android", "--include-candidates")
        for serial in ("emulator-5500", "emulator-5502", "emulator-5558"):
            self.assertIn(serial, " ".join(result["warnings"]))
        avds = [(c["device"], c["runtimeSerial"]) for c in result["candidates"]["android"] if c["inPool"]]
        self.assertEqual(avds, [("test1", "emulator-5554"), ("test2", "emulator-5560")])
        self.assertEqual(self.take("--selector", "emulator-5560")["lease"]["selector"], "test2")

    def test_avd_stable_lock_across_boot_shutdown_and_serial_reassignment(self):
        lease = self.take("--selector", "test2")["lease"]
        self.assertIsNone(lease["runtimeSerial"])
        self.running["emulator-5554"] = "test2"
        self.take("--selector", "emulator-5554", owner="two", code=4, error="DEVICE_BUSY")
        same = self.take("--selector", "emulator-5554")
        self.assertTrue(same["reused"])
        self.assertEqual(same["lease"]["leaseId"], lease["leaseId"])
        self.assertEqual(same["lease"]["runtimeSerial"], "emulator-5554")
        self.running["emulator-5554"] = "test1"
        self.take("--selector", "test2", owner="two", code=4, error="DEVICE_BUSY")
        self.assertEqual(self.cli("release", "--platform", "android", "--selector",
                                  "emulator-5554")["released"], [])
        self.assertIsNone(self.take("--selector", "test2")["lease"]["runtimeSerial"])

    def test_alias_serial_name_udid(self):
        usb = self.take("--selector", "黑鲨二")["lease"]
        self.assertEqual(usb["selector"], "usb2")
        refreshed = self.take("--selector", "usb2")["lease"]
        self.assertEqual(refreshed["leaseId"], usb["leaseId"])
        ios = self.take("--selector", "ios-test2", platform="ios")["lease"]
        self.assertEqual((ios["selector"], ios["runtimeSerial"]), ("ID2", "ID2"))
        self.take("--selector", "ID2", platform="ios", owner="two", code=4, error="DEVICE_BUSY")
        renewed = self.cli("renew", "--platform", "ios", "--selector", "ios-test2")
        self.assertEqual(renewed["lease"]["leaseId"], ios["leaseId"])
        self.assertEqual(self.cli("release", "--platform", "android", "--selector",
                                  "黑鲨二")["released"], [refreshed])

    def test_soft_preference_and_fallback(self):
        preferred = self.take("--prefer-selector", "emulator-5554")
        self.assertEqual(preferred["lease"]["selector"], "test1")
        self.assertEqual(self.take("--prefer-selector", "test1", owner="two")["lease"]["selector"], "usb1")
        self.assertEqual(self.take("--prefer-selector", "missing", owner="three")["lease"]["selector"], "usb2")
        self.assertEqual(self.take("--prefer-selector", "test-me", owner="four")["lease"]["selector"], "test2")
        failed = self.take(owner="five", code=3, error="NO_AVAILABLE_DEVICE")["error"]["details"]
        self.assertEqual(len(failed["leases"]), 4)
        self.assertEqual(failed["candidates"][0]["leasedBy"], "two")

    def test_absent_pool_devices_and_offline_usb_are_not_leasable(self):
        self.avds = ["outside"]
        self.android = ["usb1 offline"]
        self.take("--selector", "黑鲨一", code=5, error="DEVICE_NOT_FOUND")
        self.take("--selector", "test2", code=5, error="DEVICE_NOT_FOUND")
        self.take(code=3, error="NO_AVAILABLE_DEVICE")
        self.assertIn("test2", " ".join(self.cli("status", "--include-candidates")["warnings"]))

    def test_configured_avd_enters_pool_only_after_installation(self):
        self.cli("pool", "set-emulators", "--platform", "android", "--devices", "test1,test2,test3")
        self.take("--selector", "test3", code=5, error="DEVICE_NOT_FOUND")
        self.avds.insert(0, "test3")
        result = self.cli("status", "--platform", "android", "--include-candidates")
        self.assertEqual([c["selector"] for c in result["candidates"]["android"]
                          if c["kind"] == "emulator" and c["inPool"]], ["test1", "test2", "test3"])
        self.assertEqual(self.take("--selector", "test3")["lease"]["selector"], "test3")

    def test_preferred_alias_and_udid_require_live_devices(self):
        self.assertEqual(self.take("--prefer-selector", "黑鲨二")["lease"]["selector"], "usb2")
        self.assertEqual(self.take("--prefer-selector", "ID2", platform="ios")["lease"]["selector"], "ID1")
        self.ios[0]["state"] = "Booted"
        self.cli("release", "--platform", "ios", "--owner", "one")
        chosen = self.take("--prefer-selector", "ios-test2", platform="ios")
        self.assertEqual(chosen["lease"]["selector"], "ID2")
