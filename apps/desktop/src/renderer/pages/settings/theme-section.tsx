// Settings' Appearance section — the theme row.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { APPEARANCE_TITLE, THEME_HELPER, THEME_LABEL, THEME_ROW_LABEL } from '@/renderer/pages/settings/copy'
import { useThemePreference } from '@/renderer/app/theme'
import type { ThemePreference } from '@/types/theme'

export function ThemeSection() {
  const [preference, setPreference] = useThemePreference()

  return (
    <SettingsSection title={APPEARANCE_TITLE}>
      <SettingsRow label={THEME_ROW_LABEL} labelId="theme-select-label" helper={THEME_HELPER}>
        <Select value={preference} onValueChange={(value) => setPreference(value as ThemePreference)}>
          <SelectTrigger className="w-32" aria-labelledby="theme-select-label">
            <SelectValue>{THEME_LABEL[preference]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="system">{THEME_LABEL.system}</SelectItem>
            <SelectItem value="light">{THEME_LABEL.light}</SelectItem>
            <SelectItem value="dark">{THEME_LABEL.dark}</SelectItem>
          </SelectContent>
        </Select>
      </SettingsRow>
    </SettingsSection>
  )
}
