import AppKit
import Carbon
import SwiftUI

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
  var message: String?
  var devices: [SimulatorDevice]?
}

@MainActor final class PanelModel: ObservableObject {
  @Published var devices: [SimulatorDevice] = []
  @Published var selection: String?
  @Published var notice = ""
  var perform: (String, SimulatorDevice) -> Void = { _, _ in }
  var selected: SimulatorDevice? { devices.first { $0.key == selection } }

  func move(_ amount: Int) {
    guard !devices.isEmpty else { return }
    let i = devices.firstIndex { $0.key == selection } ?? 0
    selection = devices[(i + amount + devices.count) % devices.count].key
  }
  func act(_ command: String) {
    if let selected { perform(command, selected) }
  }
}

struct SwitcherView: View {
  @ObservedObject var model: PanelModel
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack {
        Text("设备切换").font(.headline)
        Spacer()
        Text("⌘⇧S").font(.caption.monospaced()).foregroundStyle(.secondary)
      }
      if model.devices.isEmpty { Text("没有运行中或在线的设备").foregroundStyle(.secondary) }
      ScrollViewReader { proxy in
        ScrollView {
          LazyVStack(spacing: 3) {
            ForEach(Array(model.devices.enumerated()), id: \.element.key) { index, d in
              Button {
                model.selection = d.key
                if d.kind != "usb" { model.act("focus") }
              } label: {
                HStack {
                  Image(systemName: d.kind == "usb" ? "cable.connector" : "iphone")
                  Text(d.label).lineLimit(1)
                  if d.favorite { Image(systemName: "star.fill").font(.caption) }
                  Spacer()
                  Text(d.works.map(\.identifier).joined(separator: " ")).font(.caption)
                  if let lease = d.lease {
                    Text("占用 · " + lease.workId).font(.caption).help(lease.owner)
                  }
                  Circle().fill(Color.green).frame(width: 6, height: 6).accessibilityLabel("在线")
                  if index < 9 && d.kind != "usb" {
                    Text("⌘\(index + 1)").font(.caption.monospaced())
                  }
                }.padding(7).contentShape(Rectangle())
              }.buttonStyle(.plain)
                .background(
                  model.selection == d.key ? Color.accentColor.opacity(0.18) : Color.clear
                )
                .cornerRadius(6).id(d.key)
            }
          }
        }.onChange(of: model.selection) { value in if let value { proxy.scrollTo(value) } }
      }
      if let selected = model.selected {
        Divider()
        HStack {
          Button("复制 UID") { model.perform("uid", selected) }
          Button("复制 DID") { model.perform("did", selected) }
          Button("发送剪贴板") { model.perform("toDevice", selected) }
          Button("拉取剪贴板") { model.perform("fromDevice", selected) }
        }.controlSize(.small)
      }
      if !model.notice.isEmpty {
        Text(model.notice).font(.caption).foregroundStyle(.secondary).fixedSize(
          horizontal: false, vertical: true)
      }
    }.padding(16).frame(width: 480, height: 350)
  }
}

@MainActor final class Switcher: NSObject, NSApplicationDelegate, NSWindowDelegate {
  let model = PanelModel()
  var panel: NSPanel!
  var hotKey: GlobalHotKey?
  var monitor: Any?
  var timer: Timer?
  var lastTrusted: Bool?
  var previous: [String: pid_t] = [:]
  var snapshot: [SimulatorDevice] = []
  var reportedNotice = ""
  let ownerPID = getppid()
  var tick = 0
  let permissionHint = "请在系统设置 → 隐私与安全性 → 辅助功能中勾选 Orca Simulator Switcher"

  func applicationDidFinishLaunching(_ notification: Notification) {
    panel = NSPanel(
      contentRect: NSRect(x: 0, y: 0, width: 480, height: 350),
      styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.level = .floating
    panel.collectionBehavior = [.canJoinAllSpaces, .transient, .fullScreenAuxiliary]
    panel.hidesOnDeactivate = true
    panel.isReleasedWhenClosed = false
    panel.contentView = NSHostingView(rootView: SwitcherView(model: model))
    panel.delegate = self
    model.perform = { [weak self] action, d in
      if action == "focus" {
        self?.panel.orderOut(nil)
        if let self,
          let exact = DeviceCatalog.locate(self.snapshot).first(where: { $0.key == d.key }),
          WindowFocuser.focus(exact)
        {
          return
        }
      }
      var message = ["type": "action", "action": action, "key": d.key]
      message["transport"] = d.transport
      send(message)
    }
    monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
      guard let self, self.panel.isKeyWindow else { return event }
      switch Int(event.keyCode) {
      case kVK_Escape: self.panel.orderOut(nil)
      case kVK_UpArrow: self.model.move(-1)
      case kVK_DownArrow: self.model.move(1)
      case kVK_Return, kVK_ANSI_KeypadEnter:
        if self.model.selected?.kind != "usb" { self.model.act("focus") }
      default:
        guard event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command,
          let index = Int(event.charactersIgnoringModifiers ?? ""), (1...9).contains(index),
          self.model.devices.count >= index, self.model.devices[index - 1].kind != "usb"
        else { return event }
        self.model.selection = self.model.devices[index - 1].key
        self.model.act("focus")
      }
      return nil
    }
    hotKey = GlobalHotKey()
    hotKey?.onInvoke = { [weak self] in self?.toggle() }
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
      model.notice = warning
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
      model.devices = devices.filter(\.online).sorted {
        if ($0.kind == "usb") != ($1.kind == "usb") { return $1.kind == "usb" }
        if $0.favorite != $1.favorite { return $0.favorite }
        return $0.label.localizedStandardCompare($1.label) == .orderedAscending
      }
      if model.selected == nil { model.selection = model.devices.first?.key }
    case "focus":
      guard let id = input.id else { return }
      let d = DeviceCatalog.locate(input.devices ?? []).first { $0.key == input.key }
      send([
        "type": "focusResult", "id": id,
        "focused": d.map(WindowFocuser.focus) == true ? "yes" : "no",
      ])
    case "notice": model.notice = input.message ?? ""
    default: break
    }
  }
  func toggle() {
    if panel.isVisible {
      panel.orderOut(nil)
      return
    }
    guard
      let screen = NSScreen.screens.first(where: { $0.frame.contains(NSEvent.mouseLocation) })
        ?? NSScreen.main
    else { return }
    send(["type": "refresh"])
    let visible = screen.visibleFrame
    panel.setFrameOrigin(
      NSPoint(x: visible.midX - panel.frame.width / 2, y: visible.maxY - panel.frame.height - 14))
    NSApp.activate(ignoringOtherApps: true)
    panel.makeKeyAndOrderFront(nil)
  }
  func windowDidResignKey(_ notification: Notification) { panel.orderOut(nil) }
  func applicationWillTerminate(_ notification: Notification) {
    hotKey = nil
    timer?.invalidate()
    if let monitor { NSEvent.removeMonitor(monitor) }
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
