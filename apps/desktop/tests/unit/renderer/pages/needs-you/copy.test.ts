import { describe, expect, it } from 'vitest'
import { needsYouLeadCopy } from '@/renderer/pages/needs-you/copy'
import type { NeedsYouItem } from '@/types/board'
import type { PullRequestCommentNode } from '@/types/github'

const FALLBACK = 'Unblock PR#907: escalated without a reason'

function needsHuman(comments: readonly PullRequestCommentNode[] | null, matchedRow: unknown = null): NeedsYouItem {
  return { kind: 'needs-human', number: 907, ticket: { kind: 'pull-request', number: 907 }, matchedRow, row: { item: { comments } } } as unknown as NeedsYouItem
}

const escalation = (summary: string, createdAt: string): PullRequestCommentNode => ({ body: `## Pipeline Escalation\n${summary}\n\nmore`, createdAt })

describe('needsYouLeadCopy — needs-human', () => {
  const comments = [escalation('10 conflicts — 8 need a decision', '2026-11-26T17:19:04Z')]
  const refused = (reason: string) => ({ decisions: { unblock: { available: false, reason } } })
  const available = { decisions: { unblock: { available: true, context: { reason: 'ignored' } } } }

  it.each([
    ['unblock available', available],
    ['refused rebase-decisions', refused('rebase-decisions')],
    ['refused agent-live', refused('agent-live')],
    ['no matched row', null],
  ])('shows the escalation summary: %s', (_name, matchedRow) => {
    expect(needsYouLeadCopy(needsHuman(comments, matchedRow))).toBe('Unblock PR#907: 10 conflicts — 8 need a decision')
  })

  it('falls back when no escalation comment exists', () => {
    expect(needsYouLeadCopy(needsHuman([{ body: 'lgtm', createdAt: '2026-11-26T17:19:04Z' }]))).toBe(FALLBACK)
  })

  it('falls back when comments were not read', () => {
    expect(needsYouLeadCopy(needsHuman(null))).toBe(FALLBACK)
  })

  it('shows the newer escalation', () => {
    const both = [escalation('old', '2026-11-25T00:00:00Z'), escalation('new', '2026-11-26T00:00:00Z')]
    expect(needsYouLeadCopy(needsHuman(both))).toBe('Unblock PR#907: new')
  })
})
