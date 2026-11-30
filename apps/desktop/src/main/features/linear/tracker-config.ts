// The pure merge of a Linear team into the text of `.claude/port.config.json`. No I/O.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { validateConfig } from '@/main/repos/config/schema'

export type MergeTrackerResult =
  | { readonly kind: 'unparseable' }
  | { readonly kind: 'already-set' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'files'; readonly files: readonly { readonly path: string; readonly content: string }[] }

/** Deterministic, so a repeat Connect finds the same branch; the `linear/` prefix keeps the tick's `N-` duplicate-pull-request predicate from matching it. */
export function linearConnectBranch(teamKey: string): string {
  return `linear/connect-${teamKey.toLowerCase()}`
}

function parseObject(text: string): Readonly<Record<string, unknown>> | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : null
  } catch {
    return null
  }
}

/** Keeps every other key and the existing order; `tracker` and `ticketPrefix` are added at the end when absent. */
export function mergeTrackerConfig(params: { readonly configText: string; readonly teamKey: string }): MergeTrackerResult {
  const config = parseObject(params.configText)
  if (config === null) return { kind: 'unparseable' }
  if (config.tracker === 'linear' && config.ticketPrefix === params.teamKey) return { kind: 'already-set' }
  const next = { ...config, tracker: 'linear', ticketPrefix: params.teamKey }
  const violation = validateConfig(next).violations.find((v) => v.path === '/tracker' || v.path === '/ticketPrefix')
  if (violation !== undefined) return { kind: 'invalid', message: `${violation.path} ${violation.message}` }
  return { kind: 'files', files: [{ path: CONFIG_PATH, content: `${JSON.stringify(next, null, 2)}\n` }] }
}
