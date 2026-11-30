// Change detection on Linear: issues updated since a per-repository cursor. The cursor is the newest `updatedAt` seen, never the local clock.
import { issuesUpdatedSince } from '@/main/linear/reads'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { GithubPrecheckOutcome } from '@/types/state'
import type { TrackerPrecheckParams } from '@/types/tracker'
import type { RepoId } from '@/utils/repos'

/** The first call reads this far back, so a change just before startup is still seen by the sweep that follows. */
const PRIMING_WINDOW_MS = 5 * 60 * 1000

interface Cursor {
  readonly cursor: string
  /** The issues updated at exactly `cursor`: the read is inclusive, so they come back every time and are not new. */
  readonly idsAtCursor: ReadonlySet<string>
}

export interface LinearPrecheck {
  readonly precheck: (subject: LinearSetupSubject, params: TrackerPrecheckParams) => Promise<GithubPrecheckOutcome>
  readonly forget: (repoId: RepoId) => void
}

export function createPrecheck(ctx: LinearReadContext): LinearPrecheck {
  const cursors = new Map<RepoId, Cursor>()

  return {
    async precheck(subject, params) {
      const now = ctx.clock.now()
      const at = now.toISOString()
      const previous = cursors.get(params.repoId)
      const since = previous?.cursor ?? new Date(now.getTime() - PRIMING_WINDOW_MS).toISOString()
      const read = await issuesUpdatedSince(ctx, subject.ticketPrefix, since)
      if (!read.ok) return { ok: false, at, error: read.message }

      const { changed, cursor, complete } = read.value
      const sinceMs = Date.parse(since)
      const isNew = (node: { readonly id: string; readonly updatedAt: string }): boolean => {
        const updatedMs = Date.parse(node.updatedAt)
        return updatedMs > sinceMs || (updatedMs === sinceMs && !(previous?.idsAtCursor.has(node.id) ?? false))
      }
      const atCursor = changed.filter((node) => Date.parse(node.updatedAt) === Date.parse(cursor)).map((node) => node.id)
      cursors.set(params.repoId, { cursor, idsAtCursor: new Set(cursor === since && previous !== undefined ? [...previous.idsAtCursor, ...atCursor] : atCursor) })

      // The first read only primes the cursor, as the first GitHub 200 primes its ETag.
      return { ok: true, at, changed: previous !== undefined && (!complete || changed.some(isNew)) }
    },

    forget(repoId) {
      cursors.delete(repoId)
    },
  }
}
