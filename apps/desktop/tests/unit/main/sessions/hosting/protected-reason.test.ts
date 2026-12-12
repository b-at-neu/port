import { describe, expect, it, vi } from 'vitest'
import { createPermissionBroker } from '@/main/sessions/hosting/permissions'
import { explainHandler } from '@/main/sessions/hosting/explain-tool'
import { stagePolicy, worktreeRelPath } from '@/main/sessions/hosting/stage-policy'
import { pathOps } from '@/main/platform/paths'
import type { PermissionResult } from '@/main/platform/sdk'

const CWD = pathOps.resolveFrom('/', 'work/wt')
const CLAUDE = pathOps.join(CWD, 'CLAUDE.md')
const edit = { file_path: CLAUDE, old_string: 'a', new_string: 'b' }

function setup(withPolicy: boolean) {
  const onDeny = vi.fn()
  const policy = stagePolicy({ cwd: CWD, sessionRequiredPaths: ['CLAUDE.md'], editAllow: [], pathOps })
  const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined, onDeny, ...(withPolicy ? { policy } : {}) })
  const ask = (input: Record<string, unknown>): Promise<PermissionResult | null> => broker.canUseTool('Edit', input, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' })
  return { broker, ask, onDeny }
}

describe('explainHandler', () => {
  it.each([CLAUDE, 'CLAUDE.md', './CLAUDE.md'])('records %s under one key', (path) => {
    const record = vi.fn()
    const result = explainHandler({ relPathOf: (raw) => worktreeRelPath(CWD, raw, pathOps), record })({ path, reason: 'Because.' })
    expect(result.isError).toBeUndefined()
    expect(record).toHaveBeenCalledWith('CLAUDE.md', 'Because.')
  })

  it('refuses a path outside the worktree and records nothing', () => {
    const record = vi.fn()
    const result = explainHandler({ relPathOf: (raw) => worktreeRelPath(CWD, raw, pathOps), record })({ path: '/etc/passwd', reason: 'Because.' })
    expect(result.isError).toBe(true)
    expect(record).not.toHaveBeenCalled()
  })
})

describe('broker reasons', () => {
  it('opens a protected edit with its reason, once', async () => {
    const { broker, ask } = setup(true)
    broker.explain('CLAUDE.md', 'Needed for the plan.')
    void ask(edit)
    expect(broker.pending().map((entry) => entry.agentReason)).toEqual(['Needed for the plan.'])
    await expect(ask(edit)).resolves.toMatchObject({ behavior: 'deny' })
    expect(broker.pending()).toHaveLength(1)
  })

  it('denies an unexplained protected edit without a ledger entry', async () => {
    const { ask, onDeny } = setup(true)
    await expect(ask(edit)).resolves.toMatchObject({ behavior: 'deny' })
    expect(onDeny).not.toHaveBeenCalled()
  })

  it('carries no reason without a policy', () => {
    const { broker, ask } = setup(false)
    void ask(edit)
    expect(broker.pending().map((entry) => entry.agentReason)).toEqual([null])
  })
})
