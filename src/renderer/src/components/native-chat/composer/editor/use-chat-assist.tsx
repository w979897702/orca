import { parseNativeChatSideChatDraft } from '../../../../../../shared/native-chat/input/commands/native-chat-side-chat-command'
import type { NativeChatComposerFieldProps } from '../../native-chat-composer-field-props'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { ChatWarmup } from '../../../../../../shared/native-chat/chat-warmup'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkPreference } from '@/work-first/work-preferences'
import type { NativeChatComposerInput } from './native-chat-composer-input'
import { insertNativeChatPromptSuggestion } from './native-chat-prompt-suggestion-accept'
import { humanDraftInsertion } from './use-native-chat-draft-events'

type Target = Pick<ChatWarmup, 'sessionId' | 'workspaceId' | 'epoch' | 'tabId'> & {
  latest?: NativeChatMessage
  antigravity: boolean
  writable: boolean
}
export const ChatAssistContext = createContext<Target | null>(null)
type Field = { workspace: string; insert: (text: string, proof?: string) => boolean }
const fields = new Map<string, Field>()

export function fillDeliveryDraft(id: string, workspace: string, text: string) {
  const field = fields.get(id)
  return field?.workspace === workspace && field.insert(text)
}

// 仅匹配整条独立的格式选择，不从自由文本推断授权或意图。
function displayChoice(target: Target | null) {
  const row = target?.latest
  if (!target?.antigravity || !row || row.role !== 'assistant' || row.blocks.length !== 1) {
    return
  }
  const [block] = row.blocks
  if (block.type !== 'text') {
    return
  }
  const match =
    /^(?:请选择(?:展示|输出)格式[：:]|Choose (?:a |the )?display format:)\s*\n[ \t]*(?:1[.、)]|[-*])\s*(表格|列表|Table|List)$/iu.exec(
      block.text.trim()
    )
  if (!match) {
    return
  }
  return {
    answer: match[1],
    proof: JSON.stringify([
      target.sessionId,
      target.epoch,
      row.id,
      row.journalRevision ?? row.timestamp,
      block.text
    ])
  }
}
const counts = { shown: 0, inserted: 0, editedSend: 0, sent: 0, canceled: 0 }
function count(key: keyof typeof counts) {
  counts[key]++
}

function useInputWarmup(
  target: Target | null,
  allowed: boolean,
  input: RefObject<NativeChatComposerInput | null>,
  empty: boolean
) {
  const enabled = useWorkPreference('warmup')
  const pending = useRef<(() => void) | null>(null)
  const { sessionId, workspaceId, tabId, epoch } = target ?? {}
  const active = allowed && enabled && target?.antigravity
  const cancel = () => {
    pending.current?.()
    pending.current = null
  }
  useLayoutEffect(() => {
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
      cancel()
    }
  }, [sessionId, workspaceId, tabId, epoch, active])
  useLayoutEffect(() => {
    if (empty) {
      cancel()
    }
  }, [empty])
  function edit({ nativeEvent }: { nativeEvent: Event }) {
    const invoke = window.api?.nativeChat?.warmup
    if (
      !active ||
      !invoke ||
      !sessionId ||
      !workspaceId ||
      !tabId ||
      !epoch ||
      pending.current ||
      !humanDraftInsertion(nativeEvent)
    ) {
      return
    }
    const intent = {
      sessionId,
      workspaceId,
      tabId,
      epoch,
      token: createNonSecureContextUuid(),
      at: Date.now()
    }
    let issued = false
    const timer = setTimeout(() => {
      const box = input.current
      if (
        !box?.value.trim() ||
        box.disabled ||
        !box.contains?.(document.activeElement) ||
        document.hidden ||
        !document.hasFocus()
      ) {
        cancel()
        return
      }
      issued = true
      void invoke(intent).catch(() => cancel())
    }, 180)
    pending.current = () => {
      clearTimeout(timer)
      if (issued) {
        setTimeout(() => void invoke({ ...intent, cancel: true }).catch(() => undefined), 150)
      }
    }
  }
  return {
    onInputCapture: edit,
    onPasteCapture: edit,
    onCompositionEndCapture: edit,
    onBlurCapture: cancel
  }
}

export function useChatAssist(props: NativeChatComposerFieldProps) {
  const {
    textareaRef: input,
    draft,
    imeEnterGesture: { isComposing: composing }
  } = props
  const suggestion = !!props.promptSuggestion || props.autocomplete.mode !== 'none'
  const blocked = !!(
    props.disabled ||
    !props.canSend ||
    props.launchPrompt ||
    props.editSession ||
    props.sendPending ||
    props.isWorking ||
    props.isStopping ||
    props.imageAttachments.length ||
    (props.sideChat && parseNativeChatSideChatDraft(draft)) ||
    props.goalMode?.active ||
    props.isDictating
  )
  const t = useTranslate()
  const target = useContext(ChatAssistContext)
  const enabled = useWorkPreference('quickDraft')
  const [ime, setIme] = useState(false)
  const allowed = !!target?.writable && !blocked
  const events = useInputWarmup(target, allowed, input, !draft.trim())
  const available = allowed && !draft && !ime && !suggestion
  const choice = enabled && available ? displayChoice(target) : undefined
  const shown = useRef<string | null>(null)
  const inserted = useRef<string | null>(null)
  const latest = target?.latest
  useLayoutEffect(() => {
    if (choice && inserted.current) {
      count('canceled')
      inserted.current = null
    }
    if (choice && shown.current !== choice.proof) {
      count('shown')
      shown.current = choice.proof
    }
    if (inserted.current && latest?.role === 'user') {
      const block = latest.blocks[0]
      count(block?.type === 'text' && block.text === inserted.current ? 'sent' : 'editedSend')
      inserted.current = null
    }
  }, [choice, latest])
  const id = target?.sessionId
  useLayoutEffect(
    () => () => {
      if (inserted.current) {
        count('canceled')
      }
      inserted.current = null
      shown.current = null
    },
    [id]
  )
  useLayoutEffect(() => {
    if (!target || !available) {
      return
    }
    const field: Field = {
      workspace: target.workspaceId,
      insert: (text, proof) => {
        if (proof && proof !== choice?.proof) {
          return false
        }
        if (!insertNativeChatPromptSuggestion(text, input.current, composing)) {
          return false
        }
        if (proof) {
          count('inserted')
          inserted.current = text
        }
        return true
      }
    }
    fields.set(target.sessionId, field)
    return () => {
      if (fields.get(target.sessionId) === field) {
        fields.delete(target.sessionId)
      }
    }
  }, [input, available, target, composing, choice])
  return {
    events: {
      ...events,
      onCompositionStartCapture: () => setIme(true),
      onCompositionEndCapture: (event: React.CompositionEvent) => {
        setIme(false)
        events.onCompositionEndCapture(event)
      }
    },
    button:
      choice && id ? (
        <Button
          size="sm"
          variant="ghost"
          type="button"
          className="max-w-full"
          onClick={() => fields.get(id)?.insert(choice.answer, choice.proof)}
        >
          <span className="truncate">
            {t('workFirst.fillChoice', 'Draft reply: {{option}}', { option: choice.answer })}
          </span>
        </Button>
      ) : null
  }
}
