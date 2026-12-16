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
export function WorkPreferenceRows() {
  const t = useTranslate()
  return (
    <>
      <Row
        name="warmup"
        title={t('workFirst.warmup', 'Warm up existing Antigravity chats while typing')}
      />
      <Row
        name="delivery"
        title={t('workFirst.delivery', 'Show delivery actions in the Work header')}
      />
      <Row
        name="quickDraft"
        title={t('workFirst.quickDraft', 'Suggest draft replies for Antigravity display choices')}
      />
    </>
  )
}
