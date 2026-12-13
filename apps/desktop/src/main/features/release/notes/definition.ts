// The release-notes flow: drafts the notes for a release that is ready to publish from the repository's own guide, and publishes only what the operator approves on the card.
import type { FlowDefinition } from '@/main/features/flow/definitions'
import { readReleaseConfig } from '@/main/features/release/config'
import { releaseNotesTools } from '@/main/features/release/notes/tools'
import { readAtDefaultRef } from '@/main/repos/config/harness'

export const releaseNotesDefinition: FlowDefinition = {
  name: 'release-notes',
  label: 'Release notes',
  target: 'main',
  writePaths: [],
  fenceHint: 'Your notes reach the operator through propose_release_notes.',
  showsPrompt: true,
  tools: (ctx, run) => releaseNotesTools(ctx, run.entry),
  available: async (ctx, entry) => {
    if (!entry.config.modules.release) return { kind: 'hidden' }
    const config = await readReleaseConfig((path) => readAtDefaultRef(ctx, entry.path, path))
    if (!config.ok) return { kind: 'disabled', reason: 'not-ready' }
    return config.config.notesGuide === null ? { kind: 'hidden' } : { kind: 'ready' }
  },
}
