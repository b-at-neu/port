// Guard: operator-sourced query builders must carry no `viewer { login }`; the sweep's writer query must carry it.
// After transport switch (#1336), `viewer { login }` will return the bot login, not the human operator.
// Any query that sources the operator identity must come from `ctx.operatorLogin()` instead.
import { describe, expect, it } from 'vitest'
import { buildGatePreflightQuery } from '@/main/github/tracker/query'
import { buildClaimPreflightQuery } from '@/main/github/tracker/query'
import { buildBacklogQuery } from '@/main/github/tracker/backlog'
import { buildStateQuery } from '@/main/github/release-query'
import { buildIssueSweepQuery } from '@/main/github/tracker/query'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const VIEWER_FIELD = 'viewer { login }'
const vocabulary = resolveDisplayVocabulary({})
const sweepPage = { after: null, connection: true }

describe('operator-identity guard — no viewer { login } in operator queries', () => {
  it('buildGatePreflightQuery carries no viewer { login }', () => {
    expect(buildGatePreflightQuery(42).document).not.toContain(VIEWER_FIELD)
  })

  it('buildClaimPreflightQuery carries no viewer { login }', () => {
    expect(buildClaimPreflightQuery(42).document).not.toContain(VIEWER_FIELD)
  })

  it('buildBacklogQuery carries no viewer { login }', () => {
    expect(buildBacklogQuery()).not.toContain(VIEWER_FIELD)
  })

  it('buildStateQuery carries no viewer { login }', () => {
    expect(buildStateQuery(true)).not.toContain(VIEWER_FIELD)
    expect(buildStateQuery(false)).not.toContain(VIEWER_FIELD)
  })
})

describe('writer-identity guard — sweep page 1 retains viewer { login } as writer source', () => {
  it('buildIssueSweepQuery page 1 carries viewer { login } for the writer identity', () => {
    expect(buildIssueSweepQuery(vocabulary, sweepPage)).toContain(VIEWER_FIELD)
  })

  it('buildIssueSweepQuery continuation pages do not re-fetch viewer { login }', () => {
    const page2 = { after: 'cursor', connection: true }
    expect(buildIssueSweepQuery(vocabulary, page2)).not.toContain(VIEWER_FIELD)
  })
})
