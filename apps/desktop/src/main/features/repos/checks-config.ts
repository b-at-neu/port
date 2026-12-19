// The pure merge of a new `commands.checks` list into the text of `.claude/port.config.json`. No I/O.
import { checkEntriesOf } from '@/main/repos/inspect'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { validateConfig } from '@/main/repos/config/schema'
import { sameChecks, type CheckEntry } from '@/utils/repos'

export type MergeChecksResult =
  | { readonly kind: 'unparseable' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'already-set' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'files'; readonly files: readonly { readonly path: string; readonly content: string }[] }

/** Deterministic, so a repeat Save finds the open pull request. */
export const CHECKS_BRANCH = 'config/checks'

function parseObject(text: string): Readonly<Record<string, unknown>> | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : null
  } catch {
    return null
  }
}

/** Replaces `commands.checks` as a whole list, keeping every other key and the existing order. Refuses (`stale`) when integration's checks are not the ones the edit started from, so a change made there is never overwritten. */
export function mergeChecksConfig(params: { readonly configText: string; readonly from: readonly CheckEntry[]; readonly to: readonly CheckEntry[] }): MergeChecksResult {
  const config = parseObject(params.configText)
  if (config === null) return { kind: 'unparseable' }
  const commands = typeof config.commands === 'object' && config.commands !== null && !Array.isArray(config.commands) ? (config.commands as Readonly<Record<string, unknown>>) : null
  const current = checkEntriesOf(commands?.checks)
  if (!sameChecks(current, params.from)) return { kind: 'stale' }
  if (sameChecks(current, params.to)) return { kind: 'already-set' }
  if (config.commands !== undefined && commands === null) return { kind: 'invalid', message: '/commands must be an object' }
  const next = { ...config, commands: { ...commands, checks: params.to } }
  const violation = validateConfig(next).violations.find((v) => v.path.startsWith('/commands'))
  if (violation !== undefined) return { kind: 'invalid', message: `${violation.path} ${violation.message}` }
  return { kind: 'files', files: [{ path: CONFIG_PATH, content: `${JSON.stringify(next, null, 2)}\n` }] }
}
