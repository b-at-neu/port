// The app-wide older-model banner above every page; it warns and never blocks.
import { useNavigate } from '@tanstack/react-router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { useOlderModels } from '@/renderer/app/use-older-models'
import { OlderModelBanner } from '@/renderer/components/older-model-banner'
import { OPEN_CONNECTIONS_LABEL } from '@/renderer/lib/runtime-copy'

export function OlderModelNotice() {
  const older = useOlderModels()
  const navigate = useNavigate()
  if (older.length === 0) return null
  return (
    <OlderModelBanner older={older} className="mx-4 mt-3 shrink-0" action={{ label: OPEN_CONNECTIONS_LABEL, onClick: () => void navigate({ to: ROUTE_IDS.settings, search: { section: 'connections' } }) }} />
  )
}
