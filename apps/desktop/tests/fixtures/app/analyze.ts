import type { AnalyzeStatusReply } from '@/types/analyze'
import type { RepoId } from '@/utils/repos'
import { WIDGETS_ID } from './repos'

const DAY_MS = 86_400_000

/** Widgets has no standards documents; every other fixture repository has an engineering document three days old and no design document. */
export function fixtureAnalyzeStatusFor(repoId: RepoId, now: Date): AnalyzeStatusReply {
  const unset = { path: null, state: 'unset', updatedAt: null } as const
  if (repoId === WIDGETS_ID) return { ok: true, engineering: unset, design: unset, running: null }
  return { ok: true, engineering: { path: 'docs/ENGINEERING.md', state: 'present', updatedAt: new Date(now.getTime() - 3 * DAY_MS).toISOString() }, design: unset, running: null }
}
