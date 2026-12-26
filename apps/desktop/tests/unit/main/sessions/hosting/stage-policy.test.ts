import { describe, expect, it } from 'vitest'
import { stagePolicy } from '@/main/sessions/hosting/stage-policy'
import { pathOps } from '@/main/platform/paths'

const CWD = pathOps.resolveFrom('/', 'work/wt')
const policy = stagePolicy({ cwd: CWD, sessionRequiredPaths: [], editAllow: [], pathOps })
const protectedPolicy = stagePolicy({ cwd: CWD, sessionRequiredPaths: ['CLAUDE.md'], editAllow: [], pathOps })
const edit = { file_path: pathOps.join(CWD, 'CLAUDE.md') }

describe('stagePolicy', () => {
  it.each(['mcp__port__check_artifact', 'mcp__port__ask_human', 'mcp__port__explain_protected_edit', 'mcp__port__handback', 'mcp__port__report_blocked', 'mcp__port__push'])('allows %s', (tool) => {
    expect(policy(tool, {}, () => false)).toEqual({ kind: 'allow' })
  })

  it('pauses a valid present_plan call on its card', () => {
    expect(policy('mcp__port__present_plan', { plan: '## Overview' }, () => false)).toEqual({ kind: 'ask', protectedPath: null })
  })

  it.each([{ plan: '   ' }, {}])('denies an invalid present_plan call outside the ledger, naming the tool', (input) => {
    expect(policy('mcp__port__present_plan', input, () => false)).toMatchObject({ kind: 'deny', ledger: false, message: expect.stringContaining('present_plan') as string })
  })

  it.each(['Bash', 'mcp__other__check_artifact', 'mcp__other__handback', 'mcp__port_app__check_artifact'])('still denies %s', (tool) => {
    expect(policy(tool, {}, () => false)).toMatchObject({ kind: 'deny' })
  })

  it('denies an unexplained protected edit outside the ledger', () => {
    expect(protectedPolicy('Edit', edit, () => false)).toMatchObject({ kind: 'deny', ledger: false })
  })

  it('pauses an explained protected edit', () => {
    expect(protectedPolicy('Edit', edit, (path) => path === 'CLAUDE.md')).toEqual({ kind: 'ask', protectedPath: 'CLAUDE.md' })
  })

  it('denies an unprotected edit plainly', () => {
    const decision = protectedPolicy('Edit', { file_path: pathOps.join(CWD, 'src', 'a.ts') }, () => true)
    expect(decision).toMatchObject({ kind: 'deny' })
    expect(decision).not.toHaveProperty('ledger')
  })
})
