// Fixture mode's canned claim preflight.
import type { ClaimPreflightResponse } from '@/types/claim'

const VIEWER = 'octo-dev'

export function fixtureClaimPreflight(now: Date): ClaimPreflightResponse {
  return {
    kind: 'resolved',
    preflight: {
      kind: 'issue',
      number: 44,
      title: 'Show the build number in the footer',
      url: 'https://github.com/acme/widgets/issues/44',
      state: 'OPEN',
      labels: [],
      assignees: [],
      viewer: VIEWER,
      blockers: { ok: true, open: [], shown: 0, total: 0 },
      readAt: now.toISOString(),
    },
    verdict: { kind: 'claimable', assigneeSituation: 'unassigned', others: [], closed: false, blockers: { ok: true, open: [], shown: 0, total: 0 } },
  }
}
