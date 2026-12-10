import AppKit
import ApplicationServices

enum SimulatorPlatform { case iOS, android, androidPhone }
struct SimulatorDevice: Decodable, Identifiable {
  struct Work: Decodable { let identifier: String }
  struct Lease: Decodable {
    let workId: String
    let owner: String
  }
  let key: String
  let kind: String
  let name: String
  let alias: String
  let favorite: Bool
  let online: Bool
  let serial: String?
  let version: String?
  let transport: String?
  let works: [Work]
  let lease: Lease?
  var processIdentifier: pid_t?
  var windowTitle: String?
  var id: String { key }
  var identifier: String { String(key.drop(while: { $0 != ":" }).dropFirst()) }
  var platform: SimulatorPlatform {
    kind == "ios" ? .iOS : kind == "avd" ? .android : .androidPhone
  }
  var runtime: String { "iOS " + (version ?? "") }
  var isRunning: Bool { online }
  var label: String { alias.isEmpty ? name : alias }
}
struct SimulatorWindowInfo {
  let platform: SimulatorPlatform
  let processIdentifier: pid_t
  let title: String
  let bounds: CGRect

  var androidName: String {
    title
      .replacingOccurrences(of: "Android Emulator - ", with: "")
      .replacingOccurrences(of: #":\d+$"#, with: "", options: .regularExpression)
  }

  var androidEndpoint: String? {
    guard let port = title.split(separator: ":").last, Int(port) != nil else { return nil }
    return "emulator-\(port)"
  }
}

enum DeviceCatalog {
  static func visibleSimulatorWindows(includeOtherSpaces: Bool = false) -> [SimulatorWindowInfo] {
    let options: CGWindowListOption = [.optionAll, .excludeDesktopElements]
    guard
      let rawWindows = CGWindowListCopyWindowInfo(options, kCGNullWindowID)
        as? [[String: Any]]
    else { return [] }

    var seen = Set<String>()
    return rawWindows.compactMap { info -> SimulatorWindowInfo? in
      guard
        let owner = info[kCGWindowOwnerName as String] as? String,
        let processIdentifier = info[kCGWindowOwnerPID as String] as? pid_t,
        let boundsData = info[kCGWindowBounds as String] as? [String: Any],
        let bounds = CGRect(dictionaryRepresentation: boundsData as CFDictionary),
        let windowNumber = info[kCGWindowNumber as String] as? Int,
        (info[kCGWindowLayer as String] as? Int) == 0,
        includeOtherSpaces || (info[kCGWindowIsOnscreen as String] as? NSNumber)?.boolValue == true,
        bounds.width > 100, bounds.height > 100
      else { return nil }

      let title = info[kCGWindowName as String] as? String ?? ""
      let platform: SimulatorPlatform
      if owner == "Simulator" || owner == "DeviceHub" || owner == "Device Hub" {
        platform = .iOS
      } else if owner.hasPrefix("qemu-system-") {
        platform = .android
      } else {
        return nil
      }

      let identity = "\(processIdentifier)|\(windowNumber)"
      guard seen.insert(identity).inserted else { return nil }
      return SimulatorWindowInfo(
        platform: platform, processIdentifier: processIdentifier, title: title, bounds: bounds
      )
    }
  }

  static func locate(_ rows: [SimulatorDevice]) -> [SimulatorDevice] {
    let windows = visibleSimulatorWindows(includeOtherSpaces: true)
    return rows.map { source in
      var d = source
      guard d.online, d.kind != "usb" else { return d }
      let matches = windows.filter { w in
        guard w.platform == d.platform else { return false }
        if d.kind == "ios" {
          return w.title == d.name || w.title == "\(d.name) – \(d.runtime)"
        }
        return w.androidName == d.identifier
          && (w.androidEndpoint == nil || w.androidEndpoint == d.serial)
      }
      if d.kind == "ios",
        rows.contains(where: {
          $0.online && $0.kind == "ios" && $0.name == d.name && $0.key != d.key
        })
      {
        return d
      }
      if matches.count == 1 {
        d.processIdentifier = matches[0].processIdentifier
        d.windowTitle = matches[0].title
      } else if AXIsProcessTrusted() {
        // 系统可能隐藏 CG 窗口标题，在候选模拟器进程中用 AX 标题再次匹配。
        let candidates = Set(windows.filter { $0.platform == d.platform }.map(\.processIdentifier))
          .compactMap { pid -> pid_t? in
            var candidate = d
            candidate.processIdentifier = pid
            return WindowFocuser.window(for: candidate) == nil ? nil : pid
          }
        if candidates.count == 1 { d.processIdentifier = candidates[0] }
      }
      return d
    }
  }
}

enum WindowFocuser {
  static func focus(_ d: SimulatorDevice) -> Bool {
    guard AXIsProcessTrusted(), let pid = d.processIdentifier,
      let app = NSRunningApplication(processIdentifier: pid),
      window(for: d) != nil
    else { return false }
    app.unhide()
    guard raiseWindow(d), activate(app) else { return false }
    return raiseWindow(d)
  }
  static func accessibilityTrusted(prompt: Bool) -> Bool {
    let options =
      [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary
    return AXIsProcessTrustedWithOptions(options)
  }

  static func activate(_ application: NSRunningApplication) -> Bool {
    if #available(macOS 14.0, *) {
      return application.activate()
    }
    return application.activate(options: [.activateIgnoringOtherApps])
  }

  static func window(for target: SimulatorDevice) -> AXUIElement? {
    guard let processIdentifier = target.processIdentifier else { return nil }
    let appElement = AXUIElementCreateApplication(processIdentifier)
    var value: CFTypeRef?
    guard
      AXUIElementCopyAttributeValue(appElement, kAXWindowsAttribute as CFString, &value)
        == .success,
      let windows = value as? [AXUIElement]
    else { return nil }

    var matches: [AXUIElement] = []
    for window in windows {
      var titleValue: CFTypeRef?
      guard
        AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleValue)
          == .success,
        let title = titleValue as? String
      else { continue }
      if target.platform == .iOS {
        // Device Hub 的窗口列表可只显示设备名，辅助功能标题还包含系统版本。
        guard title == target.name || title == "\(target.name) – \(target.runtime)" else {
          continue
        }
      } else if let windowTitle = target.windowTitle, !windowTitle.isEmpty {
        guard title == windowTitle else { continue }
      } else if target.platform == .android {
        let expected = "Android Emulator - \(target.identifier)"
        guard title == expected || title.hasPrefix(expected + ":") else { continue }
      } else {
        continue
      }
      matches.append(window)
    }
    return matches.count == 1 ? matches[0] : nil
  }

  static func raiseWindow(_ target: SimulatorDevice) -> Bool {
    guard let processIdentifier = target.processIdentifier, let window = window(for: target) else {
      return false
    }
    let appElement = AXUIElementCreateApplication(processIdentifier)
    AXUIElementSetAttributeValue(window, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
    AXUIElementSetAttributeValue(appElement, kAXFocusedWindowAttribute as CFString, window)
    AXUIElementSetAttributeValue(window, kAXMainAttribute as CFString, kCFBooleanTrue)
    return AXUIElementPerformAction(window, kAXRaiseAction as CFString) == .success
  }
}
