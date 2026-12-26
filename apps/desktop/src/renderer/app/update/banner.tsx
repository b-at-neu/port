// The Settings → Updates strip: one download state laid out horizontally, with the action on the right.
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/renderer/components/ui/button'
import { runDownloadAction } from '@/renderer/app/update/actions'
import { updateCurrentDescription } from '@/renderer/app/update/copy'
import { ProgressBar, StateIcon } from '@/renderer/app/update/download-controls'
import { ReleaseNotesLink } from '@/renderer/app/update/release-notes-link'
import type { AvailableRelease, UpdateDownloadView } from '@/types/update'

interface UpdateBannerProps {
  readonly view: UpdateDownloadView
  readonly release: AvailableRelease
  readonly current: string
}

export function UpdateBanner({ view, release, current }: UpdateBannerProps) {
  const client = useQueryClient()
  return (
    <div data-slot="update-banner" data-state={view.kind} role="status" className="flex flex-col gap-2 bg-muted px-3 py-3 wrap-break-word">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
          <StateIcon kind={view.kind} />
          <div className="flex min-w-0 flex-col">
            <span className="text-small font-medium tabular-nums text-foreground">{view.title}</span>
            <span className="text-meta text-foreground-secondary">
              {view.hint ?? updateCurrentDescription(current)}
              {view.linkLabel !== null ? <> <ReleaseNotesLink href={release.notesUrl} label={view.linkLabel} /></> : null}
            </span>
          </div>
        </div>
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
          {view.kind === 'downloading' && view.percent !== null ? <span className="text-small tabular-nums text-foreground-secondary">{`${String(view.percent)}%`}</span> : null}
          {view.buttons.map((button) => (
            <Button key={button.action} size="small" variant={button.variant} onClick={() => runDownloadAction(client, button.action, release.notesUrl)}>
              {button.label}
            </Button>
          ))}
        </div>
      </div>
      {view.kind === 'downloading' ? <ProgressBar percent={view.percent} /> : null}
    </div>
  )
}
