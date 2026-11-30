// The Tickets tab's pure decisions: which step each section is on and what it may do.
import type { PillStatus } from '@/types/components'
import type { ActionOutput } from '@/types/ipc'
import type { LinearSetupResult } from '@/types/linear'
import type { ResolvedRepoConfig } from '@/utils/repos'
import { KEY_HELP, KEY_STORED_BODY, KEY_FROM_ENV_BODY, PASS_CHECK_FIRST, SETUP_UNAVAILABLE_PILL, problemsPill } from '@/renderer/pages/repositories/tickets-copy'

type KeyStatus = ActionOutput<'linear.status'>

interface KeyModel {
  readonly pill: { readonly status: PillStatus; readonly label: string }
  readonly body: string
  readonly canSave: boolean
}

/** Refusals that no new key can fix; any other, such as an unreadable stored entry, still lets a user save a replacement. */
const UNSTORABLE = ['plaintext-backend', 'unknown-backend', 'encryption-unavailable']

export function keyStatusModel(status: KeyStatus): KeyModel {
  if (status.source === 'stored') return { pill: { status: 'success', label: 'Key saved' }, body: KEY_STORED_BODY, canSave: true }
  if (status.source === 'env') return { pill: { status: 'success', label: 'From LINEAR_API_KEY' }, body: KEY_FROM_ENV_BODY, canSave: true }
  const refusal = status.refusal
  if (refusal === null || refusal.kind === 'missing') return { pill: { status: 'idle', label: 'No key' }, body: KEY_HELP, canSave: true }
  return { pill: { status: 'danger', label: "Can't store a key" }, body: refusal.message, canSave: !UNSTORABLE.includes(refusal.kind) }
}

/** The URL's team, else the config's own on a Linear repository, else the only team there is. */
export function teamChoice(config: Pick<ResolvedRepoConfig, 'tracker' | 'ticketPrefix'>, searchTeam: string | null | undefined, teams: readonly { readonly key: string }[]): string | null {
  if (searchTeam !== null && searchTeam !== undefined) return searchTeam
  if (config.tracker === 'linear') return config.ticketPrefix
  const [only] = teams
  return teams.length === 1 && only !== undefined ? only.key : null
}

interface SetupModel {
  readonly pill: { readonly status: PillStatus; readonly label: string }
  readonly problems: readonly string[]
  readonly creatable: { readonly states: readonly string[]; readonly labels: readonly string[] }
  readonly needsLinear: boolean
}

/** A problem is creatable only when it is a missing state or label; every other kind needs a person in Linear. */
export function setupModel(result: LinearSetupResult): SetupModel {
  if (result.kind === 'passed') return { pill: { status: 'success', label: 'Set up for port' }, problems: [], creatable: { states: [], labels: [] }, needsLinear: false }
  if (result.kind === 'unavailable') return { pill: { status: 'attention', label: SETUP_UNAVAILABLE_PILL }, problems: [result.message], creatable: { states: [], labels: [] }, needsLinear: false }
  const states = result.problems.flatMap((problem) => (problem.kind === 'state-missing' ? [problem.name] : []))
  const labels = result.problems.flatMap((problem) => (problem.kind === 'label-missing' ? [problem.name] : []))
  return {
    pill: { status: 'danger', label: problemsPill(result.problems.length) },
    problems: result.problems.map((problem) => problem.message),
    creatable: { states, labels },
    needsLinear: result.problems.length > states.length + labels.length,
  }
}

type ConnectModel = { readonly kind: 'hidden' } | { readonly kind: 'disabled'; readonly reason: string } | { readonly kind: 'ready' }

export function connectModel(config: Pick<ResolvedRepoConfig, 'tracker' | 'ticketPrefix'>, team: string, setup: LinearSetupResult | undefined): ConnectModel {
  if (config.tracker === 'linear' && config.ticketPrefix === team) return { kind: 'hidden' }
  return setup?.kind === 'passed' ? { kind: 'ready' } : { kind: 'disabled', reason: PASS_CHECK_FIRST }
}
