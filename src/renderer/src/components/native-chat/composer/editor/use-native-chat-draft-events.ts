import { useCallback } from 'react'
import type { NativeChatComposerInput } from './native-chat-composer-input'

const EDITOR_INPUT = { fromEditor: true } as const

export function useNativeChatDraftEvents({
  setDraft,
  setCaret,
  setActiveSuggestion,
  handleDraftOrCaretChange,
  flushDraftAppends,
  flushPendingAttachments,
  draft
}: {
  draft: string
  setDraft: (text: string, options: typeof EDITOR_INPUT) => void
  setCaret: (caret: number) => void
  setActiveSuggestion: (index: number) => void
  handleDraftOrCaretChange: (text: string, caret: number) => void
  flushDraftAppends: () => void
  flushPendingAttachments: () => void
}) {
  const onDraftChange = useCallback(
    (value: string, element: NativeChatComposerInput) => {
      const caret = element.selectionStart ?? value.length
      setDraft(value, EDITOR_INPUT)
      setCaret(caret)
      handleDraftOrCaretChange(value, caret)
      setActiveSuggestion(0)
    },
    [setDraft, setCaret, handleDraftOrCaretChange, setActiveSuggestion]
  )
  return {
    onDraftChange,
    // The pointer moving onto an `@` row gives it the one highlight.
    onHoverMentionOption: setActiveSuggestion,
    onTextareaSelect: (element: NativeChatComposerInput) => {
      const caret = element.selectionStart ?? element.value.length
      setCaret(caret)
      handleDraftOrCaretChange(element.value, caret)
      setActiveSuggestion(0)
    },
    onImeSettled: (element: NativeChatComposerInput) => {
      if (element.value !== draft) {
        onDraftChange(element.value, element)
      }
      flushDraftAppends()
      flushPendingAttachments()
    }
  }
}

// 草稿回放、附件和建议也会触发 onDraftChange，只有浏览器产生的编辑事件才表示人工输入。
export function humanDraftInsertion(event: Event): boolean {
  if (!event.isTrusted) {
    return false
  }
  if (event instanceof CompositionEvent) {
    return event.type === 'compositionend' && !!event.data
  }
  if (event instanceof ClipboardEvent) {
    return !!event.clipboardData?.getData('text/plain') && !event.clipboardData.files.length
  }
  return (
    event instanceof InputEvent &&
    !event.isComposing &&
    event.inputType === 'insertText' &&
    !!event.data
  )
}
