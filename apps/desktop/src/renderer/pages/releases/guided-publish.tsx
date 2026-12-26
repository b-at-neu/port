// The ready-to-publish step when the repository has a release guide: start a notes session, or fall back to the plain editor.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/renderer/components/ui/button'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { openSession } from '@/renderer/app/navigation'
import { adoptSession } from '@/renderer/session/actions'
import { DRAFT_NOTES, DRAFT_NOTES_STARTING, WRITE_NOTES_HERE, draftReusedToast, draftStartFailed, notesGuideLine, readyToPublishCopy } from '@/renderer/pages/releases/copy'
import type { ReleaseStatus } from '@/types/release'
import type { RepoId } from '@/utils/repos'

interface GuidedPublishProps {
  readonly repoId: RepoId
  readonly status: ReleaseStatus
  readonly version: string
  readonly notesGuide: string
  /** Today's editor, shown when the operator writes the notes themselves. */
  readonly fallback: ReactNode
}

export function GuidedPublish({ repoId, status, version, notesGuide, fallback }: GuidedPublishProps) {
  const [manual, setManual] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const start = useActionMutation('flow.start')

  if (manual) return fallback

  async function handleDraft(): Promise<void> {
    setFailure(null)
    const result = await start.perform({ repoId, flow: 'release-notes', target: { kind: 'main' }, subject: `v${version}`, message: `Draft the release notes for v${version}.` })
    if (result === 'unreachable') return
    if (!result.ok) {
      setFailure(draftStartFailed(result.reason))
      return
    }
    adoptSession(result.snapshot)
    openSession(result.snapshot.sessionKey)
    if (result.reused) toast(draftReusedToast(version))
  }

  return (
    <div data-slot="guided-publish" className="flex flex-col gap-2 px-4 py-2 wrap-anywhere">
      <p className="text-body text-foreground">{readyToPublishCopy(version, status.production ?? 'the production branch')}</p>
      <p className="text-small text-muted-foreground">{notesGuideLine(notesGuide)}</p>
      {failure !== null ? <p className="text-meta text-destructive">{failure}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="small" disabled={start.pending} onClick={() => void handleDraft()}>
          {start.pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
          {start.pending ? DRAFT_NOTES_STARTING : DRAFT_NOTES}
        </Button>
        <Button variant="ghost" size="small" onClick={() => setManual(true)}>
          {WRITE_NOTES_HERE}
        </Button>
      </div>
    </div>
  )
}
