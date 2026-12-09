import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'

export function useWorkBoardDismiss(onClose: () => void) {
  const [visible, setVisible] = useState(true)
  const pending = useRef<(() => void) | null>(null)

  function dismiss(afterClose = onClose) {
    if (!pending.current && visible) {
      pending.current = afterClose
      setVisible(false)
    }
  }

  const onDismiss = useCallback(() => {
    const run = pending.current
    pending.current = null
    run?.()
  }, [])

  useEffect(() => {
    if (!visible && Platform.OS !== 'ios') {
      onDismiss()
    }
  }, [visible, onDismiss])

  return { visible, dismiss, onDismiss }
}
