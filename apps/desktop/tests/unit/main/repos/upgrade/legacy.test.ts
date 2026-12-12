import { describe, expect, it } from 'vitest'
import type { UpgradeFacts, UpgradeState } from '@/main/repos/config/migrations'
import { legacyMigration } from '@/main/repos/upgrade/legacy'

const facts: UpgradeFacts = { integration: 'dev', production: 'main', approvalGate: false, tracker: 'github', overrideEntries: [], appVersion: '2.0.0', releaseRepo: 'o/port' }

function run(config: Record<string, unknown>) {
  const state: UpgradeState = { config, texts: {}, reasons: {} }
  const applied = legacyMigration.apply(state, facts)
  if (!applied.ok) throw new Error(applied.reason)
  return applied.state.config
}

describe('the 2.0 migration, whatever the source', () => {
  it.each<[string, Record<string, unknown>]>([
    ['unstamped', { repo: 'o/a' }],
    ['stamped', { repo: 'o/a', portVersion: '1.7' }],
  ])('drops appOnly and the post-publish hook with its rules (%s)', (_name, base) => {
    const config = run({ ...base, appOnly: true, release: { postPublishHook: 'make post' }, extraAllow: ['Bash(make post)', 'Bash(make post *)', 'Bash(make *)'] })
    expect(config).not.toHaveProperty('appOnly')
    expect(config).not.toHaveProperty('release')
    expect(config.extraAllow).toEqual(['Bash(make *)'])
  })

  it('keeps the rest of `release` when only the hook goes', () => {
    expect(run({ repo: 'o/a', release: { postPublishHook: 'x', repo: 'o/r' } }).release).toEqual({ repo: 'o/r' })
  })

  it.each<[string, Record<string, unknown>, boolean]>([
    ['unstamped drops it', { repo: 'o/a' }, false],
    ['a mangled version counts as unstamped', { repo: 'o/a', portVersion: 'banana' }, false],
    ['stamped keeps it', { repo: 'o/a', portVersion: '1.7' }, true],
  ])('commands.artifacts: %s', (_name, base, kept) => {
    const commands = run({ ...base, commands: { artifacts: 'node a.mjs', tick: 'node t.mjs' } }).commands as Record<string, unknown>
    expect('artifacts' in commands).toBe(kept)
    expect(commands).not.toHaveProperty('tick')
  })
})
