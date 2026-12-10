import { describe, expect, it } from 'vitest'
import { retireAppOnlyMigration } from '@/main/repos/upgrade/retire-app-only'
import type { UpgradeFacts, UpgradeState } from '@/main/repos/config/migrations'

const FACTS: UpgradeFacts = { integration: 'dev', production: 'main', approvalGate: true, tracker: 'github', overrideEntries: [], appVersion: '1.7.0', releaseRepo: 'b-at-neu/port' }

function stateOf(config: Record<string, unknown>): UpgradeState {
  return { config, texts: {}, reasons: {} }
}

describe('retireAppOnlyMigration', () => {
  it.each([true, false])('drops appOnly: %s and says why', (value) => {
    const result = retireAppOnlyMigration.apply(stateOf({ repo: 'a/b', appOnly: value }), FACTS)
    if (!result.ok) throw new Error(result.reason)
    expect(result.state.config).toEqual({ repo: 'a/b' })
    expect(Object.values(result.state.reasons).flat()).toEqual(['remove `appOnly`; ownership comes from `.port/cockpit.json`'])
  })

  it('leaves a config without the key alone', () => {
    const result = retireAppOnlyMigration.apply(stateOf({ repo: 'a/b' }), FACTS)
    if (!result.ok) throw new Error(result.reason)
    expect(result.state.config).toEqual({ repo: 'a/b' })
    expect(result.state.reasons).toEqual({})
  })

  it('also retires the plugin commands in the same migration', () => {
    const result = retireAppOnlyMigration.apply(stateOf({ repo: 'a/b', appOnly: true, commands: { worktrees: 'node w.mjs' } }), FACTS)
    if (!result.ok) throw new Error(result.reason)
    expect(result.state.config).toEqual({ repo: 'a/b', commands: {} })
    expect(Object.values(result.state.reasons).flat()).toHaveLength(2)
  })
})
