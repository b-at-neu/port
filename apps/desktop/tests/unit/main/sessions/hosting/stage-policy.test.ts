import { describe, expect, it } from 'vitest'
import { stagePolicy } from '@/main/sessions/hosting/stage-policy'
import { CHECK_ARTIFACT_TOOL } from '@/main/sessions/hosting/artifact-tool'
import { pathOps } from '@/main/platform/paths'

const policy = stagePolicy({ cwd: '/work/wt', sessionRequiredPaths: [], editAllow: [], pathOps })

describe('stagePolicy', () => {
  it('allows the check_artifact tool', () => {
    expect(policy(CHECK_ARTIFACT_TOOL, { kind: 'commit', file: 'x' })).toEqual({ kind: 'allow' })
  })

  it.each(['Bash', 'mcp__other__check_artifact', 'mcp__port_app__other'])('still denies %s', (tool) => {
    expect(policy(tool, {})).toMatchObject({ kind: 'deny' })
  })
})
