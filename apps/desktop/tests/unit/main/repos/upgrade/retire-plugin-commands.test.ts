import { describe, expect, it } from 'vitest'
import { retirePluginCommands } from '@/main/repos/upgrade/retire-plugin-commands'
import type { UpgradeState } from '@/main/repos/config/migrations'

function stateOf(config: Record<string, unknown>): UpgradeState {
  return { config, texts: {}, reasons: {} }
}

describe('retirePluginCommands', () => {
  it('removes the five keys and their permission rules, and says why per key', () => {
    const next = retirePluginCommands(
      stateOf({
        commands: { bootstrap: ['pnpm install'], artifacts: 'node scripts/a.mjs', worktrees: 'node w.mjs', budget: 'node b.mjs', tracker: 'node t.mjs', tick: 'node scripts/port-tick.ts', forensics: 'node f.mjs' },
        extraAllow: ['Bash(node w.mjs)', 'Bash(node w.mjs *)', 'Bash(node b.mjs *)', 'Bash(node t.mjs)', 'Bash(node scripts/port-tick.ts)', 'Bash(node f.mjs *)', 'Bash(node keep.mjs)'],
      }),
    )
    expect(next.config).toEqual({ commands: { bootstrap: ['pnpm install'], artifacts: 'node scripts/a.mjs' }, extraAllow: ['Bash(node keep.mjs)'] })
    expect(next.reasons['.claude/port.config.json']).toHaveLength(5)
  })

  it('drops an emptied extraAllow', () => {
    const next = retirePluginCommands(stateOf({ commands: { worktrees: 'node w.mjs' }, extraAllow: ['Bash(node w.mjs)'] }))
    expect(next.config).toEqual({ commands: {} })
  })

  it('leaves a config without the keys alone', () => {
    const state = stateOf({ commands: { bootstrap: [] } })
    expect(retirePluginCommands(state)).toBe(state)
  })
})
