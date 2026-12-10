import { describe, expect, it } from 'vitest'
import { retirePostPublishHookMigration } from '@/main/repos/upgrade/retire-post-publish-hook'
import type { UpgradeFacts, UpgradeState } from '@/main/repos/config/migrations'

const FACTS: UpgradeFacts = { integration: 'dev', production: 'main', approvalGate: true, tracker: 'github', overrideEntries: [], appVersion: '1.6.3', releaseRepo: 'b-at-neu/port' }

function stateOf(config: Record<string, unknown>): UpgradeState {
  return { config, texts: {}, reasons: {} }
}

const CASES: readonly { name: string; config: Record<string, unknown>; expected: Record<string, unknown>; changed: boolean }[] = [
  {
    name: 'drops the key and the two rules that ran its command',
    config: { release: { postPublishHook: 'node scripts/dev-window.ts', versionSource: 'package' }, extraAllow: ['Bash(node scripts/dev-window.ts)', 'Bash(node scripts/dev-window.ts *)', 'Bash(pnpm test)'] },
    expected: { release: { versionSource: 'package' }, extraAllow: ['Bash(pnpm test)'] },
    changed: true,
  },
  {
    name: 'drops the release block when the key was its only member',
    config: { release: { postPublishHook: 'node scripts/dev-window.ts' } },
    expected: {},
    changed: true,
  },
  { name: 'leaves a config without the key alone', config: { release: { versionSource: 'package' } }, expected: { release: { versionSource: 'package' } }, changed: false },
  { name: 'drops a null key', config: { release: { postPublishHook: null, versionSource: 'package' } }, expected: { release: { versionSource: 'package' } }, changed: true },
]

describe('retirePostPublishHookMigration', () => {
  it.each(CASES)('$name', ({ config, expected, changed }) => {
    const result = retirePostPublishHookMigration.apply(stateOf(config), FACTS)
    if (!result.ok) throw new Error(result.reason)
    expect(result.state.config).toEqual(expected)
    expect(Object.keys(result.state.reasons).length > 0).toBe(changed)
    const again = retirePostPublishHookMigration.apply(result.state, FACTS)
    expect(again.ok && again.state.config).toEqual(expected)
  })
})
