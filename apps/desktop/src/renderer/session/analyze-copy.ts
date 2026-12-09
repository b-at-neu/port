// The words on the analyze flow's plugin, skill and wrap-up cards.
import type { PluginPick } from '@/types/analyze'

export const ANALYZE_CARD_SENDING = 'Sending…'
export const ANALYZE_FEEDBACK_PLACEHOLDER = 'Say what to change, or leave empty to skip.'

export const PLUGINS_HEADING = 'Plugins to review'
export const PLUGINS_CONTINUE = 'Continue'
export const PLUGINS_SKIP = 'Skip plugins'
export const PLUGINS_EMPTY = 'No plugin fits this repository.'
export const PLUGINS_SEARCHED_LABELS = { marketplaces: 'Marketplaces', claudeAi: 'Claude.ai', web: 'Web' } as const

export const PLUGINS_DECLINED_MESSAGE = 'The operator skipped the plugin recommendations. Do not call install_plugin; continue with the next step.'
export const PLUGIN_INSTALL_DECLINED_MESSAGE = 'The operator declined this plugin. Do not retry it; continue with the next one.'

export const PLUGIN_INSTALL_HEADING = 'Install a plugin'
export const PLUGIN_INSTALL_CONFIRM = 'Declare plugin'
export const PLUGIN_INSTALL_DECLINE = 'Decline'

export const SKILL_HEADING = 'Skill to review'
export const SKILL_ADD = 'Add skill'
export const SKILL_KEEP_EDITING = 'Keep editing'
export const SKILL_EVIDENCE_LABEL = 'Evidence'
export const SKILL_COVERAGE_LABEL = 'What nothing else covers'

export const WRAP_UP_HEADING = 'Analyze is done'
export const WRAP_UP_FINISH = 'Finish'
export const WRAP_UP_NO_FINDINGS = 'No findings to file.'
export const WRAP_UP_OPEN_PR = 'Open the pull request'

export function pluginTokens(pick: Pick<PluginPick, 'alwaysOnTokens'>): string {
  return pick.alwaysOnTokens === null ? 'Context cost not measured' : `About ${String(pick.alwaysOnTokens)} always-on tokens`
}

export function pluginSurface(pick: Pick<PluginPick, 'surface' | 'tier'>): string {
  return `${pick.surface} · ${pick.tier === 'web' ? 'found on the web' : 'in a marketplace'}`
}

export function pluginInstallEffect(pick: Pick<PluginPick, 'id' | 'tier'>): string {
  return pick.tier === 'web' ? `Declares ${pick.id} and its marketplace in .claude/settings.json on the analyze branch.` : `Declares ${pick.id} in .claude/settings.json on the analyze branch.`
}

export function wrapUpFile(count: number): string {
  return count === 1 ? 'File 1 ticket' : `File ${String(count)} tickets`
}

export function analyzeAnswerFailed(kind: string): string {
  return `Couldn't send your decision: ${kind}`
}
