import AppKit
import ApplicationServices

private enum DeviceHubResize {
  static func dragBorder(of window: AXUIElement, frame: CGRect, to size: CGSize, on screen: CGRect)
    -> Bool
  {
    guard NSEvent.pressedMouseButtons == 0,
      CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .mouseMoved) > 0.4,
      let pointer = CGEvent(source: nil)?.location
    else { return false }
    let dh = size.height - frame.height
    let dw = size.width - frame.width
    let edges = [
      (CGPoint(x: frame.midX, y: frame.maxY), CGVector(dx: 0, dy: dh)),
      (CGPoint(x: frame.midX, y: frame.minY - 1), CGVector(dx: 0, dy: -dh)),
      (CGPoint(x: frame.maxX, y: frame.midY), CGVector(dx: dw, dy: 0)),
      (CGPoint(x: frame.minX - 1, y: frame.midY), CGVector(dx: -dw, dy: 0)),
    ]
    for (start, delta) in edges where max(abs(delta.dx), abs(delta.dy)) > 2 {
      // 第一次拖动的一个点用于启动系统缩放，随后补上这段距离。
      let distance = max(abs(delta.dx), abs(delta.dy))
      let first = CGPoint(x: start.x + delta.dx / distance, y: start.y + delta.dy / distance)
      let end = CGPoint(x: first.x + delta.dx, y: first.y + delta.dy)
      guard screen.contains(start), screen.contains(end),
        isBorder(start, of: window),
        let move = event(.mouseMoved, at: start),
        let down = event(.leftMouseDown, at: start),
        let begin = event(.leftMouseDragged, at: first),
        let drag = event(.leftMouseDragged, at: end),
        let up = event(.leftMouseUp, at: end)
      else { continue }
      move.post(tap: .cghidEventTap)
      Thread.sleep(forTimeInterval: 0.04)
      guard NSEvent.pressedMouseButtons == 0,
        let current = CGEvent(source: nil)?.location, current.isClose(to: start, tolerance: 1)
      else { return false }
      guard isBorder(start, of: window) else {
        CGWarpMouseCursorPosition(pointer)
        return false
      }
      for e in [down, begin, drag, up] {
        e.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.04)
      }
      if let current = CGEvent(source: nil)?.location,
        current.isClose(to: end, tolerance: 2)
      {
        CGWarpMouseCursorPosition(pointer)
      }
      return true
    }
    return false
  }

  private static func isBorder(_ point: CGPoint, of window: AXUIElement) -> Bool {
    var hit: AXUIElement?
    return AXUIElementCopyElementAtPosition(
      AXUIElementCreateSystemWide(), Float(point.x), Float(point.y), &hit) == .success
      && hit.map { CFEqual($0, window) } == true
  }

  private static func event(_ type: CGEventType, at point: CGPoint) -> CGEvent? {
    let event = CGEvent(
      mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
    event?.flags = [.maskCommand]
    return event
  }
}

@MainActor
enum WindowPositionStore {
  private static var framesURL: URL!
  private static var savedPositions: [String: [String: Double]] = [:]
  static func load(_ url: URL) throws {
    framesURL = url
    if FileManager.default.fileExists(atPath: url.path) {
      savedPositions = try JSONDecoder().decode(
        [String: [String: Double]].self, from: Data(contentsOf: url))
    }
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
  }
  private static var pendingRestores: [String: Date] = [:]
  private static var captureCandidates: [String: (frame: CGRect, since: Date)] = [:]
  private static var borderAttempts: [String: Int] = [:]
  private static var unrestoredSizes: [String: CGSize] = [:]
  private static var iosWindows: [String: AXUIElement] = [:]
  private static var resizeAttempted = Set<String>()
  private static var restoreCandidates: [String: (frame: CGRect, since: Date)] = [:]

  static func capture(_ devices: [SimulatorDevice], immediate: Bool = false) {
    let windows = DeviceCatalog.visibleSimulatorWindows()
    var positions = savedPositions
    var changed = false
    for device in devices where device.isRunning {
      let observed: CGRect?
      if device.platform == .iOS && WindowFocuser.accessibilityTrusted(prompt: false) {
        guard let window = WindowFocuser.window(for: device) else {
          iosWindows.removeValue(forKey: device.id)
          captureCandidates.removeValue(forKey: device.id)
          continue
        }
        if iosWindows[device.id].map({ CFEqual($0, window) }) != true {
          iosWindows[device.id] = window
          captureCandidates.removeValue(forKey: device.id)
          _ = beginRestore(for: device)
        }
        observed = frame(of: window)
      } else {
        observed = currentFrame(for: device, windows: windows)
      }
      guard !isRestorePending(for: device), let frame = observed,
        frame.width > 0, frame.height > 0
      else { continue }
      if !immediate {
        let now = Date()
        guard let candidate = captureCandidates[device.id],
          candidate.frame.isClose(to: frame, tolerance: 1)
        else {
          captureCandidates[device.id] = (frame, now)
          continue
        }
        guard now.timeIntervalSince(candidate.since) >= 3 else { continue }
      }
      captureCandidates.removeValue(forKey: device.id)
      var size = frame.size
      if let rejected = unrestoredSizes[device.id], rejected.isClose(to: size, tolerance: 2),
        let old = positions[device.id], let width = old["width"], let height = old["height"]
      {
        // 保留上次希望恢复的尺寸，直到用户实际改变窗口大小。
        size = CGSize(width: width, height: height)
      } else {
        unrestoredSizes.removeValue(forKey: device.id)
      }
      let saved = [
        "x": Double(frame.origin.x), "y": Double(frame.origin.y),
        "width": Double(size.width), "height": Double(size.height),
      ]
      if positions[device.id] != saved {
        positions[device.id] = saved
        changed = true
      }
    }
    if changed {
      do {
        try JSONEncoder().encode(positions).write(to: framesURL, options: .atomic)
        savedPositions = positions
      } catch { NSLog("设备窗口位置保存失败：%@", error.localizedDescription) }
    }
  }

  private static func currentFrame(
    for device: SimulatorDevice, windows: [SimulatorWindowInfo]
  ) -> CGRect? {
    guard let processIdentifier = device.processIdentifier else { return nil }
    let candidates = windows.filter {
      $0.platform == device.platform && $0.processIdentifier == processIdentifier
    }
    if let windowTitle = device.windowTitle,
      let frame = candidates.first(where: { $0.title == windowTitle })?.bounds
    {
      return frame
    }
    if device.platform == .android {
      return candidates.max(by: { $0.bounds.area < $1.bounds.area })?.bounds
    }
    return nil
  }

  static func beginRestore(for device: SimulatorDevice) -> Bool {
    guard savedPositions[device.id] != nil else { return false }
    pendingRestores[device.id] = Date().addingTimeInterval(90)
    captureCandidates.removeValue(forKey: device.id)
    borderAttempts.removeValue(forKey: device.id)
    resizeAttempted.remove(device.id)
    restoreCandidates.removeValue(forKey: device.id)
    return true
  }

  static func isRestorePending(for device: SimulatorDevice) -> Bool {
    guard let deadline = pendingRestores[device.id] else { return false }
    if deadline > Date() { return true }
    if !WindowFocuser.accessibilityTrusted(prompt: false) {
      pendingRestores[device.id] = Date().addingTimeInterval(90)
      return true
    }
    cancelRestore(for: device)
    return false
  }

  static func cancelRestore(for device: SimulatorDevice) {
    pendingRestores.removeValue(forKey: device.id)
    borderAttempts.removeValue(forKey: device.id)
    resizeAttempted.remove(device.id)
    restoreCandidates.removeValue(forKey: device.id)
  }

  static func restore(_ device: SimulatorDevice) -> Bool {
    guard isRestorePending(for: device),
      WindowFocuser.accessibilityTrusted(prompt: false),
      let window = WindowFocuser.window(for: device),
      let saved = savedPositions[device.id],
      let x = saved["x"], let y = saved["y"],
      let width = saved["width"], let height = saved["height"],
      width > 0, height > 0,
      let current = frame(of: window)
    else { return false }

    if device.platform == .iOS {
      if let previous = iosWindows[device.id], !CFEqual(previous, window) {
        borderAttempts.removeValue(forKey: device.id)
        resizeAttempted.remove(device.id)
        restoreCandidates.removeValue(forKey: device.id)
      }
      iosWindows[device.id] = window
    }
    let desired = CGRect(x: x, y: y, width: width, height: height)
    let screens = NSScreen.screens
    guard let primaryTop = screens.first?.frame.maxY else { return false }
    let visibleFrames = screens.map { screen in
      CGRect(
        x: screen.visibleFrame.minX,
        y: primaryTop - screen.visibleFrame.maxY,
        width: screen.visibleFrame.width,
        height: screen.visibleFrame.height)
    }
    guard
      let visible = visibleFrames.max(by: {
        $0.intersection(desired).area < $1.intersection(desired).area
      })
    else { return false }
    let desiredSize = CGSize(
      width: min(CGFloat(width), visible.width),
      height: min(CGFloat(height), visible.height))
    if resizeAttempted.insert(device.id).inserted {
      // Emulator 会异步按最小尺寸或宽高比修正窗口，重复写入会与其自身缩放互相争抢。
      var sizeSettable: DarwinBoolean = false
      if AXUIElementIsAttributeSettable(window, kAXSizeAttribute as CFString, &sizeSettable)
        == .success,
        sizeSettable.boolValue,
        !current.size.isClose(to: desiredSize, tolerance: 2)
      {
        var size = desiredSize
        if let sizeValue = AXValueCreate(.cgSize, &size) {
          _ = AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, sizeValue)
        }
      }
    }
    guard let settled = frame(of: window) else { return false }
    let now = Date()
    guard let candidate = restoreCandidates[device.id],
      candidate.frame.isClose(to: settled, tolerance: 2)
    else {
      restoreCandidates[device.id] = (settled, now)
      return false
    }
    guard now.timeIntervalSince(candidate.since) >= 6 else { return false }
    // 模拟器可能声明尺寸可设置，却拒绝当前尺寸；位置恢复仍应继续。
    let size = settled.size
    // 屏幕布局变化后，将整个窗口限制在可见区域内。
    var origin = CGPoint(
      x: min(max(desired.minX, visible.minX), max(visible.minX, visible.maxX - size.width)),
      y: min(max(desired.minY, visible.minY), max(visible.minY, visible.maxY - size.height))
    )
    if !settled.origin.isClose(to: origin, tolerance: 2) {
      guard let value = AXValueCreate(.cgPoint, &origin),
        AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, value) == .success
      else {
        return false
      }
    }
    guard let actual = frame(of: window),
      actual.origin.isClose(to: origin, tolerance: 2)
    else {
      return false
    }
    if device.platform == .iOS, let pid = device.processIdentifier,
      NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.dt.Devices",
      !actual.size.isClose(to: desiredSize, tolerance: 2)
    {
      unrestoredSizes[device.id] = actual.size
      guard borderAttempts[device.id, default: 0] < 2 else {
        cancelRestore(for: device)
        return false
      }
      if DeviceHubResize.dragBorder(of: window, frame: actual, to: desiredSize, on: visible) {
        borderAttempts[device.id, default: 0] += 1
        restoreCandidates.removeValue(forKey: device.id)
      } else {
        // 窗口可能被其他应用遮住，露出边框后再恢复。
        pendingRestores[device.id] = Date().addingTimeInterval(90)
      }
      return false
    }
    unrestoredSizes.removeValue(forKey: device.id)
    cancelRestore(for: device)
    return true
  }

  private static func frame(of window: AXUIElement) -> CGRect? {
    var positionValue: CFTypeRef?
    var sizeValue: CFTypeRef?
    guard
      AXUIElementCopyAttributeValue(window, kAXPositionAttribute as CFString, &positionValue)
        == .success,
      AXUIElementCopyAttributeValue(window, kAXSizeAttribute as CFString, &sizeValue) == .success,
      let positionValue, let sizeValue,
      CFGetTypeID(positionValue) == AXValueGetTypeID(),
      CFGetTypeID(sizeValue) == AXValueGetTypeID()
    else { return nil }
    var origin = CGPoint.zero
    var size = CGSize.zero
    guard AXValueGetValue(positionValue as! AXValue, .cgPoint, &origin),
      AXValueGetValue(sizeValue as! AXValue, .cgSize, &size)
    else { return nil }
    return CGRect(origin: origin, size: size)
  }
}

extension CGRect {
  fileprivate var area: CGFloat { isNull ? 0 : width * height }

  fileprivate func isClose(to other: CGRect, tolerance: CGFloat) -> Bool {
    origin.isClose(to: other.origin, tolerance: tolerance)
      && size.isClose(to: other.size, tolerance: tolerance)
  }
}

extension CGPoint {
  fileprivate func isClose(to other: CGPoint, tolerance: CGFloat) -> Bool {
    abs(x - other.x) <= tolerance && abs(y - other.y) <= tolerance
  }
}

extension CGSize {
  fileprivate func isClose(to other: CGSize, tolerance: CGFloat) -> Bool {
    abs(width - other.width) <= tolerance && abs(height - other.height) <= tolerance
  }
}
