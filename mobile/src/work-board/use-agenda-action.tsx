import { errorMessage } from '../../../src/shared/errors/error-message'
import { useState, useRef, useEffect } from 'react'
import { Button } from '../ui/components/Button'

export function useAgendaAction(showLoading = false) {
  const [busy, setBusy] = useState<string>()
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
        disabled={!action || !!busy}
        loading={showLoading && busy === label}
        onPress={async () => {
          if (!action || request.current) {
            return
          }
          const token = Symbol()
          request.current = token
          const current = () => request.current === token
          setBusy(label)
          setError('')
          try {
            await action(current)
          } catch (cause) {
            if (current()) {
              setError(errorMessage(cause))
            }
          } finally {
            if (current()) {
              request.current = null
              setBusy(undefined)
            }
          }
        }}
      />
    )
  }
  return {
    actionButton,
    error,
    reset() {
      request.current = null
      setError('')
      setBusy(undefined)
    }
  }
}
