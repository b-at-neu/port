// The tools a release-notes session gets: one read of what shipped plus the repository's guide, and the notes card. The handler publishes only the operator-approved text, and only through the same publish path the Releases page uses.
import type { AppContext } from '@/main/app/context'
import { createNotesGate } from '@/main/features/release/notes/gate'
import { releaseRunOf, releaseStatusOf } from '@/main/features/release/resolve'
import { readAtDefaultRef } from '@/main/repos/config/harness'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { ReadyEntry } from '@/types/actions'
import type { FlowToolset } from '@/types/flow'
import { releaseNotesShape } from '@/utils/release/notes'

const text = (value: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) })

export function releaseNotesTools(ctx: AppContext, entry: ReadyEntry): FlowToolset {
  const gate = createNotesGate()
  let published = false

  async function readRelease(): Promise<ToolResult> {
    const response = await releaseStatusOf(ctx, { repoId: entry.id })
    if (!response.ok) return text(response.message, true)
    const { status } = response
    if (status.phase.kind !== 'ready-to-publish') return text(`Nothing is ready to publish: the release is at ${status.phase.kind}.`, true)
    if (status.notesGuide === null) return text('docs.release is not set, so there is no guide to follow.', true)
    const guide = await readAtDefaultRef(ctx, entry.path, status.notesGuide)
    if (!guide.ok) return text(`docs.release names ${status.notesGuide}, which isn't readable on the default ref: ${guide.message}. Fix the path, then start again.`, true)

    gate.recordRead(status.phase.version)
    return text(
      JSON.stringify({
        version: status.phase.version,
        previousTag: status.sinceTag,
        production: status.production,
        pullRequests: status.entries.map(({ number, title, url, labels, dependency }) => ({ number, title, url, labels, dependency })),
        guide: { path: status.notesGuide, text: guide.text },
      }),
    )
  }

  async function publish(): Promise<ToolResult> {
    const approved = gate.take()
    if (approved === null) return text('Nothing is approved to publish. Call propose_release_notes and wait for the operator.', true)
    const result = await releaseRunOf(ctx, { repoId: entry.id, step: 'publish', version: approved.version, notes: approved.notes })
    switch (result.kind) {
      case 'published':
        published = true
        return text(JSON.stringify({ published: result.url }))
      case 'refused':
        return text(result.message, true)
      case 'failed':
        return text(`Publishing failed at ${result.step}: ${result.stderr.trim().split(/\r?\n/).pop() ?? ''}`, true)
      case 'opened':
        return text('The release was opened instead of published. Report this to the operator.', true)
    }
  }

  return {
    tools: [
      { name: 'read_release', description: 'Reads the release that is ready to publish: its version, the previous tag, the merged pull requests and the repository\'s release guide.', shape: {}, handler: readRelease },
      {
        name: 'propose_release_notes',
        description: "Shows the operator your draft notes. It returns only after the operator published the release; otherwise you get their feedback. port runs the pre-publish checks itself; don't list them.",
        shape: releaseNotesShape,
        card: { kind: 'release-notes', ready: () => gate.ready() },
        handler: publish,
      },
    ],
    onApproved: ({ card }) => {
      if (card.kind === 'release-notes') gate.approve(card.input.notes)
    },
    finished: () => published,
  }
}
