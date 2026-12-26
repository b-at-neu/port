// Fixture mode's own canned audit log: one entry per row shape the Audit screen renders.
import type { ActionInput } from '@/types/ipc'
import type { FixtureScenario } from '@/types/fixtures'
import type { AuditEntry, AuditRead, LabelAuditEntry } from '@/types/writes'
import { isLabelAuditEntry } from '@/types/writes'
import { WIDGETS_ID } from './repos'

const REPO = 'acme/widgets'

function minutesAgo(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString()
}

function labelEntry(now: Date, minutes: number, number: number, action: string, call: readonly string[] | null, result: LabelAuditEntry['result'], commentBytes: number | null = null): LabelAuditEntry {
  return {
    at: minutesAgo(now, minutes),
    repo: REPO,
    repoId: WIDGETS_ID,
    kind: 'issue',
    number,
    action,
    ownership: 'app',
    precondition: null,
    observed: null,
    call,
    commentBytes,
    result,
  }
}

/** `attention` carries the full failure mix; every other scenario keeps the same rows but applied, with the `stop` verify failure as the screen's one deliberate failure row. */
function cannedEntries(now: Date, attention: boolean): readonly AuditEntry[] {
  const edit = (number: number): readonly string[] => ['gh', 'issue', 'edit', String(number), '--repo', REPO]
  const comment = ['gh', 'issue', 'comment', '41', '--repo', REPO, '--body-file', 'comment.md']
  return [
    {
      at: minutesAgo(now, 2880),
      repoId: WIDGETS_ID,
      repo: REPO,
      action: 'worktree-reclaim',
      issue: null,
      force: null,
      call: ['node', 'scripts/port-worktrees.mjs', 'reclaim'],
      removed: attention ? ['impl-30'] : ['impl-30', 'impl-33'],
      failed: attention ? ['impl-33'] : [],
      result: attention ? 'partial' : 'applied',
      failure: null,
    },
    labelEntry(now, 1440, 41, 'unblock', comment, { kind: 'applied', argv: comment }, 212),
    {
      at: minutesAgo(now, 420),
      repoId: WIDGETS_ID,
      repo: REPO,
      action: 'branch-push',
      branch: '38-export-widgets',
      sha: attention ? null : '9f2c1ab4d7e05b3a6c8f1e2d4a5b6c7d8e9f0a1b',
      commits: 2,
      forced: true,
      call: ['gh', 'api', '--method', 'PATCH', `repos/${REPO}/git/refs/heads/38-export-widgets`],
      result: attention ? 'failed' : 'applied',
      failure: attention ? 'Repository rule violations found.' : null,
    },
    labelEntry(now, 360, 38, 'auto-approve-plan', edit(38), { kind: 'applied', argv: edit(38) }),
    labelEntry(now, 240, 41, 'observe-refresh', edit(41), { kind: 'applied', argv: edit(41) }),
    labelEntry(now, 180, 38, 'pause', edit(38), { kind: 'applied', argv: edit(38) }),
    attention
      ? labelEntry(now, 120, 38, 'resume', null, { kind: 'precondition-failed', conflict: { kind: 'precondition-failed', expected: ['paused'], observed: ['ready'], readAt: minutesAgo(now, 120) } })
      : labelEntry(now, 120, 38, 'resume', edit(38), { kind: 'applied', argv: edit(38) }),
    labelEntry(now, 90, 38, 'approve-plan', null, { kind: 'mirror-failed', mirror: { kind: 'write-failed', classification: 'network', stderr: 'dial tcp: lookup api.github.com: no such host', reread: null } }),
    labelEntry(now, 75, 41, 'stage-claim', null, { kind: 'state-unsaved', message: 'ENOSPC: no space left on device' }),
    labelEntry(now, 60, 41, 'retry', null, { kind: 'no-op' }),
    labelEntry(now, 15, 41, 'stop', edit(41), { kind: 'verify-failed', message: 'The re-read still showed the old labels.' }),
    {
      at: minutesAgo(now, 10),
      repoId: WIDGETS_ID,
      repo: REPO,
      action: 'ticket-create',
      number: null,
      related: null,
      key: 'ENG-42',
      relatedKey: null,
      bodyBytes: 1840,
      titleChanged: false,
      ownership: 'app',
      call: null,
      result: 'failed',
      failure: 'Linear returned a rate-limit error.',
      refusal: null,
    },
  ]
}

export function fixtureAuditRead(now: Date, scenario: FixtureScenario, request: ActionInput<'audit.list'>): AuditRead {
  if (scenario === 'empty') return { ok: true, entries: [], malformed: 0, previousPath: null, readAt: now.toISOString() }

  const attention = scenario === 'attention'
  const entries = cannedEntries(now, attention).filter(
    (entry) => (request.repoId === null || entry.repoId === request.repoId) && (request.number === null || (isLabelAuditEntry(entry) && entry.number === request.number)),
  )
  return { ok: true, entries, malformed: attention ? 1 : 0, previousPath: attention ? '/fixture/userData/writes.prev.jsonl' : null, readAt: now.toISOString() }
}
