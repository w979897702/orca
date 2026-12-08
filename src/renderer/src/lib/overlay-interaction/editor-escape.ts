const editorEscapes = new WeakSet<KeyboardEvent>()

// Radix 在 document 捕获阶段处理 Esc，保留这次按键给编辑器并阻止外层关闭。
export function delegateOverlayEscapeToEditor(event: KeyboardEvent): void {
  if (!event.defaultPrevented) {
    editorEscapes.add(event)
    event.preventDefault()
  }
}

export function wasEditorEscapeConsumed(event: KeyboardEvent): boolean {
  return event.defaultPrevented && !editorEscapes.has(event)
}
