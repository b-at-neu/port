// The app-managed block of the analyze pull request body: what plugins and skills were committed, kept as JSON so a later commit can extend it.
import type { AnalyzeExtra } from '@/types/analyze'
import { PR_FOOTER } from '@/utils/analyze/pr'

const BEGIN = '<!-- port-analyze:extras '
const END = '<!-- port-analyze:extras:end -->'
const BLOCK = /<!-- port-analyze:extras (\{.*?\}) -->[\s\S]*?<!-- port-analyze:extras:end -->\n?/

const SETTINGS_PATH = '.claude/settings.json'
const SKILL_PATH = /^\.claude\/skills\/[a-z0-9]+(-[a-z0-9]+)*\/SKILL\.md$/

/** The only paths a plugin or skill commit may write. */
export function isStepPath(step: 'plugin' | 'skill', path: string): boolean {
  return step === 'plugin' ? path === SETTINGS_PATH : SKILL_PATH.test(path)
}

function isExtra(value: unknown): value is AnalyzeExtra {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  if (record['kind'] === 'plugin') return typeof record['id'] === 'string' && typeof record['why'] === 'string'
  return record['kind'] === 'skill' && typeof record['name'] === 'string'
}

export function readExtras(body: string): readonly AnalyzeExtra[] {
  const match = BLOCK.exec(body)
  if (match === null || match[1] === undefined) return []
  try {
    const parsed: unknown = JSON.parse(match[1].replaceAll('\\u002d\\u002d', '--'))
    return Array.isArray(parsed) ? parsed.filter(isExtra) : []
  } catch {
    return []
  }
}

function escaped(extras: readonly AnalyzeExtra[]): string {
  return JSON.stringify(extras).replaceAll('--', '\\u002d\\u002d')
}

function pluginLines(plugins: readonly Extract<AnalyzeExtra, { kind: 'plugin' }>[]): string[] {
  const measured = plugins.filter((plugin) => plugin.alwaysOnTokens !== null)
  const total = measured.reduce((sum, plugin) => sum + (plugin.alwaysOnTokens ?? 0), 0)
  const unmeasured = plugins.length - measured.length
  const lines = ['## Plugins', '', ...plugins.map((plugin) => `- \`${plugin.id}\` (${plugin.surface}, ${plugin.tier}): ${plugin.why}`), '']
  lines.push(`Always-on context: about ${String(total)} tokens${unmeasured > 0 ? `, plus ${String(unmeasured)} unmeasured` : ''}.`)
  return lines
}

function skillLines(skills: readonly Extract<AnalyzeExtra, { kind: 'skill' }>[]): string[] {
  return ['## Generated skills', '', ...skills.map((skill) => `- \`${skill.name}\` (${skill.archetype})${skill.replaced ? ', replaced an existing skill' : ''}`)]
}

function rendered(extras: readonly AnalyzeExtra[]): string {
  const plugins = extras.filter((extra): extra is Extract<AnalyzeExtra, { kind: 'plugin' }> => extra.kind === 'plugin')
  const skills = extras.filter((extra): extra is Extract<AnalyzeExtra, { kind: 'skill' }> => extra.kind === 'skill')
  const sections = [...(plugins.length > 0 ? [pluginLines(plugins)] : []), ...(skills.length > 0 ? [skillLines(skills)] : [])]
  return `${BEGIN}${escaped(extras)} -->\n${sections.map((lines) => lines.join('\n')).join('\n\n')}\n${END}\n`
}

/** Replaces the extras block with one carrying `extras`, merged over what is there by key; no extras leaves the body untouched. */
export function withExtras(body: string, additions: readonly AnalyzeExtra[]): string {
  const keyOf = (extra: AnalyzeExtra): string => (extra.kind === 'plugin' ? `plugin:${extra.id}` : `skill:${extra.name}`)
  const merged = new Map<string, AnalyzeExtra>()
  for (const extra of [...readExtras(body), ...additions]) merged.set(keyOf(extra), extra)
  const stripped = body.replace(BLOCK, '')
  if (merged.size === 0) return stripped
  const block = rendered([...merged.values()])
  const at = stripped.lastIndexOf(PR_FOOTER)
  if (at === -1) return `${stripped.trimEnd()}\n\n${block}`
  return `${stripped.slice(0, at).trimEnd()}\n\n${block}${stripped.slice(at)}`
}
