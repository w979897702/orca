import { useState, useRef, useEffect } from 'react'
import { Button } from '../ui/components/Button'

export function useAgendaAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  function actionButton(
    label: string,
    action?: (current: () => boolean) => Promise<void>,
    active = false
  ) {
    return (
      <Button
        size="sm"
        variant={active ? 'primary' : 'secondary'}
        label={label}
        disabled={!action || busy}
        onPress={async () => {
          if (!action || request.current) {
            return
          }
          const token = Symbol()
          request.current = token
          const current = () => request.current === token
          setBusy(true)
          setError('')
          try {
            await action(current)
          } catch (cause) {
            if (current()) {
              setError(cause instanceof Error ? cause.message : String(cause))
            }
          } finally {
            if (current()) {
              request.current = null
              setBusy(false)
            }
          }
        }}
      />
    )
  }
  return { actionButton, error }
}
