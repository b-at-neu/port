import { describe, expect, it } from 'vitest'
import { setupModel } from '@/renderer/lib/setup-model'
import type { GhStatus } from '@/types/gh'
import type { ReposListResponse } from '@/types/ipc'
import type { RuntimeDiagnosis, RuntimePreflight, RuntimeProbe } from '@/types/runtime'
import type { QueryState } from '@/types/setup'

const preflight = (diagnosis: RuntimeDiagnosis): QueryState<RuntimePreflight> => ({
  status: 'success',
  data: { checkedAt: '2026-01-01T00:00:00.000Z', executable: null, version: null, credentials: { present: true, expiresAt: null, hasRefreshToken: true }, apiKeyInEnvironment: false, diagnosis, detail: null },
})
const gh = (kind: GhStatus['kind']): QueryState<GhStatus> => ({ status: 'success', data: { kind, checkedAt: '2026-01-01T00:00:00.000Z', account: null, scopes: null, message: 'x' } })
const repos = (count: number): QueryState<ReposListResponse> => ({ status: 'success', data: { ok: true, repositories: Array.from({ length: count }, (_, index) => ({ id: `r${index}` })) } as unknown as ReposListResponse })
const PENDING = { status: 'pending' } as const
const VERIFIED = { diagnosis: 'verified', checkedAt: '2026-01-01T00:00:00.000Z', repo: 'o/a', elapsedMs: 1200, apiKeyInEnvironment: false, detail: null } as RuntimeProbe

interface Case {
  readonly name: string
  readonly claude: QueryState<RuntimePreflight>
  readonly probe?: RuntimeProbe
  readonly gh: QueryState<GhStatus>
  readonly repos: QueryState<ReposListResponse>
  readonly done: readonly boolean[]
  readonly blockedBy: readonly (readonly number[])[]
  readonly complete: boolean
}

const CASES: readonly Case[] = [
  { name: 'nothing set up', claude: preflight('cli-missing'), gh: gh('missing'), repos: repos(0), done: [false, false, false, false, false], blockedBy: [[], [1], [], [3], [1, 2, 3, 4]], complete: false },
  { name: 'tools present, signed out, no repository', claude: preflight('unauthenticated'), gh: gh('signed-out'), repos: repos(0), done: [true, false, true, false, false], blockedBy: [[], [], [], [], [2, 4]], complete: false },
  { name: 'claude installed but not yet tested counts as signed in', claude: preflight('unverified'), gh: gh('signed-in'), repos: repos(0), done: [true, true, true, true, false], blockedBy: [[], [], [], [], []], complete: false },
  { name: 'everything done once sign-in is tested', claude: preflight('unverified'), probe: VERIFIED, gh: gh('signed-in'), repos: repos(2), done: [true, true, true, true, true], blockedBy: [[], [], [], [], []], complete: true },
  { name: 'unread queries are not done', claude: PENDING, gh: PENDING, repos: PENDING, done: [false, false, false, false, false], blockedBy: [[], [1], [], [3], [1, 2, 3, 4]], complete: false },
]

describe('setupModel steps', () => {
  it.each(CASES)('$name', (scenario) => {
    const model = setupModel(scenario.claude, scenario.probe ?? null, scenario.gh, scenario.repos)
    expect(model.steps.map((step) => step.done)).toEqual(scenario.done)
    expect(model.steps.map((step) => step.blockedBy)).toEqual(scenario.blockedBy)
    expect(model.complete).toBe(scenario.complete)
  })
})
