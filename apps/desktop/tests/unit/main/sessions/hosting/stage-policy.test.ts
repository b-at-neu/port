import { describe, expect, it } from 'vitest'
import { stagePolicy } from '@/main/sessions/hosting/stage-policy'
import { pathOps } from '@/main/platform/paths'

const policy = stagePolicy({ cwd: '/work/wt', sessionRequiredPaths: [], editAllow: [], pathOps })

describe('stagePolicy', () => {
  it.each(['mcp__port__check_artifact', 'mcp__port__handback', 'mcp__port__report_blocked'])('allows %s', (tool) => {
    expect(policy(tool, {})).toEqual({ kind: 'allow' })
  })

  it.each(['Bash', 'mcp__other__check_artifact', 'mcp__other__handback', 'mcp__port__ask_human', 'mcp__port_app__check_artifact'])('still denies %s', (tool) => {
    expect(policy(tool, {})).toMatchObject({ kind: 'deny' })
  })
})
