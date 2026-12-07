// A ticket's key is its number rendered under the repository's `ticketPrefix`. Pure and shared by both processes: no other file builds or parses a ticket identity.

export type ItemKind = 'issue' | 'pull-request'

/** The issue trackers a repository's tickets can live on. */
export type TrackerVendor = 'github' | 'linear'

const DEFAULT_PREFIX = '#'
const PR_AGENTS: readonly string[] = ['review', 'revise']

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `#<n>` for the `#` prefix, otherwise `<prefix>-<n>`; `'N'` renders the form for copy that names it generically. */
export const ticketKey = (prefix: string, number: number | 'N'): string => (prefix === DEFAULT_PREFIX ? `#${String(number)}` : `${prefix}-${String(number)}`)

/** An issue's ticket key; a pull request is always GitHub's, so `#N`. */
export const itemKey = (prefix: string, kind: ItemKind, number: number): string => (kind === 'issue' ? ticketKey(prefix, number) : `#${String(number)}`)

/** The branch- and folder-safe form: the bare number for `#` or a pull request, otherwise `<prefix>-<n>`. */
export const keyToken = (prefix: string, kind: ItemKind, number: number): string =>
  prefix === DEFAULT_PREFIX || kind === 'pull-request' ? String(number) : `${prefix}-${String(number)}`

/** Whether a regex built from these patterns needs the `i` flag: only a non-`#` prefix matches case-insensitively. */
export const patternFlags = (prefix: string): string => (prefix === DEFAULT_PREFIX ? '' : 'i')

/** Regex source matching a key and capturing its number. */
export const keyPattern = (prefix: string): string => (prefix === DEFAULT_PREFIX ? '#(\\d+)' : `${escapeRegex(prefix)}-(\\d+)`)

/** Regex source matching a branch or folder token and capturing its number. */
export const tokenPattern = (prefix: string): string => (prefix === DEFAULT_PREFIX ? '(\\d+)' : `${escapeRegex(prefix)}-(\\d+)`)

/** A ticket number from the repository's key form or a bare integer; `null` for anything else or zero. */
export function parseTicketKey(prefix: string, text: string): number | null {
  const trimmed = text.trim()
  const match = new RegExp(`^(?:${keyPattern(prefix)}|(\\d+))$`, patternFlags(prefix)).exec(trimmed)
  const number = Number(match?.[1] ?? match?.[2])
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

const kindOfAgent = (agent: string): ItemKind => (PR_AGENTS.includes(agent) ? 'pull-request' : 'issue')

/** The dispatch-ledger description of an in-flight item: the agent and its key, a pull request agent's key being the pull request's. */
export const descriptionOf = (prefix: string, agent: string, number: number): string => `${agent} ${itemKey(prefix, kindOfAgent(agent), number)}`

/** The inverse of `descriptionOf`; `null` for anything malformed or numbered zero. */
export function parseDescription(prefix: string, text: string): { readonly agent: string; readonly number: number } | null {
  const space = text.indexOf(' ')
  const agent = text.slice(0, space)
  if (space < 0 || !/^[a-z]+$/.test(agent)) return null
  const keyPrefix = kindOfAgent(agent) === 'issue' ? prefix : DEFAULT_PREFIX
  const match = new RegExp(`^${keyPattern(keyPrefix)}$`, patternFlags(keyPrefix)).exec(text.slice(space + 1))
  const number = Number(match?.[1])
  return number > 0 ? { agent, number } : null
}
