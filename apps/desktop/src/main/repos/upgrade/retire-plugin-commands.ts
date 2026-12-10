// The plugin runs its own tools from its install folder, so these `commands.*` keys, and the permission rules that ran them, go.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { UpgradeState } from '@/main/repos/config/migrations'
import { isRecord } from '@/utils/guards'

export const RETIRED_COMMAND_KEYS = ['worktrees', 'budget', 'tracker', 'tick', 'forensics'] as const

export function retirePluginCommands(state: UpgradeState): UpgradeState {
  const commands = state.config.commands
  if (!isRecord(commands)) return state
  const present = RETIRED_COMMAND_KEYS.filter((key) => key in commands)
  if (present.length === 0) return state

  const config: Record<string, unknown> = { ...state.config }
  const remaining: Record<string, unknown> = { ...commands }
  const retiredRules: string[] = []
  for (const key of present) {
    const command = remaining[key]
    if (typeof command === 'string') retiredRules.push(`Bash(${command})`, `Bash(${command} *)`)
    delete remaining[key]
  }
  config.commands = remaining

  const allow = config.extraAllow
  if (Array.isArray(allow)) {
    const kept = allow.filter((rule) => !retiredRules.includes(rule as string))
    if (kept.length > 0) config.extraAllow = kept
    else delete config.extraAllow
  }

  const added = present.map((key) => `remove \`commands.${key}\`; the plugin runs its tools from its install folder`)
  return { ...state, config, reasons: { ...state.reasons, [CONFIG_PATH]: [...(state.reasons[CONFIG_PATH] ?? []), ...added] } }
}
