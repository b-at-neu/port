// The older-model warning, shared by the app-wide notice and the Connections tab.
import { ErrorBanner } from '@/renderer/components/error-banner'
import { CLI_UPDATE_COMMAND, olderModelSentence } from '@/renderer/lib/runtime-copy'
import type { OlderModel } from '@/utils/runtime/models'

interface OlderModelBannerProps {
  readonly older: readonly OlderModel[]
  readonly action: { readonly label: string; readonly onClick: () => void }
  readonly className?: string
}

export function OlderModelBanner({ older, action, className }: OlderModelBannerProps) {
  return (
    <div data-slot="older-model-banner" className={className}>
      <ErrorBanner
        tone="attention"
        action={action}
        message={
          <>
            {olderModelSentence(older)} Run <code className="font-mono">{CLI_UPDATE_COMMAND}</code>.
          </>
        }
      />
    </div>
  )
}
