import AppKit
import Carbon

final class GlobalHotKey {
  private var reference: EventHotKeyRef?
  private var handler: EventHandlerRef?
  var onInvoke: (() -> Void)?
  private(set) var registrationStatus: OSStatus = -1

  init() {
    var eventType = EventTypeSpec(
      eventClass: OSType(kEventClassKeyboard),
      eventKind: UInt32(kEventHotKeyPressed)
    )
    InstallEventHandler(
      GetApplicationEventTarget(),
      { _, _, context in
        guard let context else { return noErr }
        let hotKey = Unmanaged<GlobalHotKey>.fromOpaque(context).takeUnretainedValue()
        DispatchQueue.main.async { hotKey.onInvoke?() }
        return noErr
      },
      1,
      &eventType,
      Unmanaged.passUnretained(self).toOpaque(),
      &handler
    )

    let identifier = EventHotKeyID(signature: OSType(0x5349_4D53), id: 1)  // SIMS
    registrationStatus = RegisterEventHotKey(
      UInt32(kVK_ANSI_S),
      UInt32(cmdKey | shiftKey),
      identifier,
      GetApplicationEventTarget(),
      0,
      &reference
    )
  }

  deinit {
    if let reference { UnregisterEventHotKey(reference) }
    if let handler { RemoveEventHandler(handler) }
  }
}
