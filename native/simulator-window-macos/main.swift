import AppKit
import Carbon

func send(_ message: [String: String]) {
  do {
    var bytes = try JSONEncoder().encode(message)
    bytes.append(10)
    try FileHandle.standardOutput.write(contentsOf: bytes)
  } catch { NSApp.terminate(nil) }
}

struct Instruction: Decodable {
  var type: String
  var id: String?
  var key: String?
  var devices: [SimulatorDevice]?
}

@MainActor final class Switcher: NSObject, NSApplicationDelegate {
  var hotKey: GlobalHotKey?
  var timer: Timer?
  var lastTrusted: Bool?
  var previous: [String: pid_t] = [:]
  var snapshot: [SimulatorDevice] = []
  var reportedNotice = ""
  let ownerPID = getppid()
  var tick = 0
  let permissionHint = "请在系统设置 → 隐私与安全性 → 辅助功能中勾选 Orca Simulator Switcher"

  func applicationDidFinishLaunching(_ notification: Notification) {
    hotKey = GlobalHotKey()
    hotKey?.onInvoke = { send(["type": "hotkey", "action": "toggleDeviceConsole"]) }
    if hotKey?.registrationStatus != noErr { reportedNotice = "无法注册 ⌘⇧S，请检查快捷键占用" }
    refreshGeometry()
    send(["type": "refresh"])
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
      Task { @MainActor in
        guard let self else { return }
        guard getppid() == self.ownerPID else {
          NSApp.terminate(nil)
          return
        }
        self.refreshGeometry()
        self.tick += 1
        if self.tick % 8 == 0 { send(["type": "refresh"]) }
      }
    }
    DispatchQueue.global(qos: .utility).async {
      while let line = readLine() {
        guard let instruction = try? JSONDecoder().decode(Instruction.self, from: Data(line.utf8))
        else { continue }
        DispatchQueue.main.async { self.receive(instruction) }
      }
      DispatchQueue.main.async { NSApp.terminate(nil) }
    }
  }

  func refreshGeometry() {
    let trusted = AXIsProcessTrusted()
    if trusted != lastTrusted {
      lastTrusted = trusted
      let warning = [reportedNotice, trusted ? "" : permissionHint].filter { !$0.isEmpty }.joined(
        separator: " · ")
      send(["type": "status", "message": warning])
    }
    guard trusted, !snapshot.isEmpty else { return }
    let devices = DeviceCatalog.locate(snapshot.filter { $0.online && $0.kind != "usb" })
    var next: [String: pid_t] = [:]
    for d in devices {
      if let pid = d.processIdentifier {
        next[d.key] = pid
        if previous[d.key] != pid { _ = WindowPositionStore.beginRestore(for: d) }
      }
    }
    previous = next
    WindowPositionStore.capture(devices)
    for d in devices { _ = WindowPositionStore.restore(d) }
  }
  func receive(_ input: Instruction) {
    switch input.type {
    case "snapshot":
      guard let devices = input.devices else { return }
      snapshot = devices
    case "focus":
      guard let id = input.id else { return }
      let d = DeviceCatalog.locate(input.devices ?? []).first { $0.key == input.key }
      send([
        "type": "focusResult", "id": id,
        "focused": d.map(WindowFocuser.focus) == true ? "yes" : "no",
      ])
    default: break
    }
  }
  func applicationWillTerminate(_ notification: Notification) {
    hotKey = nil
    timer?.invalidate()
  }
}

let environment = ProcessInfo.processInfo.environment
if environment["ORCA_BACKGROUND_LAUNCH"] == "1" || environment["ORCA_E2E_HEADLESS"] == "1"
  || environment["NODE_ENV"] == "test" || environment["VITEST"] != nil
  || environment["ORCA_E2E_USER_DATA_DIR"] != nil
{
  exit(0)
}
guard CommandLine.arguments.count == 2 else { exit(64) }
MainActor.assumeIsolated {
  do { try WindowPositionStore.load(URL(fileURLWithPath: CommandLine.arguments[1])) } catch {
    NSLog("窗口位置文件不可用：%@", error.localizedDescription)
    exit(1)
  }
  let application = NSApplication.shared
  let delegate = Switcher()
  application.delegate = delegate
  application.setActivationPolicy(.accessory)
  withExtendedLifetime(delegate) { application.run() }
}
