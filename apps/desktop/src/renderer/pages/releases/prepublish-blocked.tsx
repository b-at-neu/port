// The ready-to-publish block when port's built-in pre-publish checks fail: what failed and how to fix it, with no way to publish.
import { ErrorBanner } from '@/renderer/components/error-banner'
import { prePublishBlockedCopy, prePublishFixHint } from '@/renderer/pages/releases/copy'
import type { PrePublishFailure } from '@/types/release'
import { describePrePublishFailure } from '@/utils/release/prepublish'

interface PrePublishBlockedProps {
  readonly version: string
  readonly production: string
  readonly commit: string
  readonly failures: readonly PrePublishFailure[]
}

export function PrePublishBlocked({ version, production, commit, failures }: PrePublishBlockedProps) {
  return (
    <div data-slot="prepublish-blocked" className="flex flex-col gap-2 px-4 py-2 wrap-anywhere">
      <ErrorBanner message={prePublishBlockedCopy(version, production, commit)} />
      <ul className="flex list-disc flex-col gap-1 pl-9">
        {failures.map((failure) => {
          const line = describePrePublishFailure(failure, version)
          return (
            <li key={line} className="text-small text-foreground">
              {line}
            </li>
          )
        })}
      </ul>
      <p className="text-small text-muted-foreground">{prePublishFixHint(production)}</p>
    </div>
  )
}
