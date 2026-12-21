import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { boardRpc, boardSettingsChanged } from '@/components/work-board/work-board-rpc'
import { useTranslate } from '@/i18n/use-translate'
import {
  useWorkPreference,
  changeWorkPreference,
  type WorkPreference
} from '@/work-first/work-preferences'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'

function Row({ name, title }: { name: WorkPreference; title: string }) {
  const enabled = useWorkPreference(name)
  return (
    <SearchableSetting title={title}>
      <SettingsSwitchRow
        label={title}
        checked={enabled}
        onChange={(value) => changeWorkPreference(name, value)}
      />
    </SearchableSetting>
  )
}
function ReleaseManagementRow() {
  const t = useTranslate()
  const [enabled, setEnabled] = useState<boolean>()
  const [saving, setSaving] = useState(false)
  const title = t(
    'workFirst.releaseManagement',
    'Version management and release calendar (this computer)'
  )
  useEffect(() => {
    let disposed = false
    void boardRpc('settings').then(
      (settings) => {
        if (!disposed) {
          setEnabled(settings.releaseManagementEnabled ?? true)
        }
      },
      (error) => {
        if (!disposed) {
          toast.error(String(error))
        }
      }
    )
    return () => {
      disposed = true
    }
  }, [])
  async function save(value: boolean) {
    setSaving(true)
    try {
      const settings = await boardRpc('settings.update', { releaseManagementEnabled: value })
      const enabled = settings.releaseManagementEnabled ?? true
      setEnabled(enabled)
      window.dispatchEvent(new CustomEvent(boardSettingsChanged, { detail: enabled }))
    } catch (error) {
      toast.error(String(error))
    }
    setSaving(false)
  }
  return (
    <SearchableSetting title={title}>
      <SettingsSwitchRow
        label={title}
        description={t(
          'workFirst.releaseManagementHint',
          'Turning this off hides versions, schedules, and the release calendar on this computer and connected phones, and stops Feishu calendar sync.'
        )}
        checked={enabled ?? false}
        disabled={enabled === undefined || saving}
        onChange={(value) => void save(value)}
      />
    </SearchableSetting>
  )
}

export function WorkPreferenceRows() {
  const t = useTranslate()
  return (
    <>
      <ReleaseManagementRow />
      <Row
        name="warmup"
        title={t('workFirst.warmup', 'Warm up existing Antigravity chats while typing')}
      />
      <Row
        name="quickDraft"
        title={t('workFirst.quickDraft', 'Suggest draft replies for Antigravity display choices')}
      />
    </>
  )
}
