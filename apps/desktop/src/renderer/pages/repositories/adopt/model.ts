// Pure: the adopt form's draft, its validation, and what the confirm dialog says it will do.
import { blankRunRows, checkDraftsOf, checksOf } from '@/renderer/components/check-rows-model'
import type { CheckDraft } from '@/renderer/components/check-rows-model'
import { setupModel } from '@/renderer/pages/repositories/tickets-model'
import type { AdoptionInspection, AdoptPrefill } from '@/types/adoption'
import type { ActionOutput } from '@/types/ipc'
import type { LinearSetupResult } from '@/types/linear'
import { isSafeRef } from '@/utils/adoption'
import type { AdoptForm } from '@/utils/adoption'
import { LABEL_MAP_KEYS, resolveDisplayVocabulary } from '@/utils/labels/display'

export type BranchSetup = 'two' | 'one'

export type Tracker = AdoptForm['tracker']

export interface AdoptDraft {
  readonly tracker: Tracker
  /** Kept while the tracker is GitHub, so switching back restores it; `formOf` ignores it then. */
  readonly team: string | null
  readonly setup: BranchSetup
  readonly integration: string
  /** Kept while the setup is One branch, so switching back restores it. */
  readonly production: string
  readonly install: string
  readonly checks: readonly CheckDraft[]
  readonly modules: AdoptForm['modules']
}

export type ProblemField = 'repo' | 'integration' | 'production' | 'checks' | 'team'

export type ProblemKey = 'blank-integration' | 'unsafe-branch' | 'blank-production' | 'same-branch' | 'blank-check' | 'no-github-origin' | 'no-team'

const PACKAGE_MANAGERS: readonly string[] = ['npm', 'pnpm', 'yarn', 'bun']

/** A team in the URL starts the draft on Linear; otherwise it starts on the repository's own tracker. */
export function draftOf(prefill: AdoptPrefill, seedTeam: string | null): AdoptDraft {
  return {
    tracker: seedTeam === null ? prefill.tracker : 'linear',
    team: seedTeam ?? prefill.ticketPrefix,
    setup: prefill.production === null ? 'one' : 'two',
    integration: prefill.integration,
    production: prefill.production ?? '',
    install: prefill.bootstrap[0] ?? '',
    checks: checkDraftsOf(prefill.checks),
    modules: prefill.modules,
  }
}

export function withSetup(draft: AdoptDraft, setup: BranchSetup): AdoptDraft {
  return setup === 'one' ? { ...draft, setup, modules: { ...draft.modules, release: false } } : { ...draft, setup }
}

function packageManagerFrom(command: string | undefined): string | null {
  const first = command?.trim().split(/\s+/)[0]
  return first !== undefined && PACKAGE_MANAGERS.includes(first) ? first : null
}

export function packageManagerOf(install: string, checks: readonly string[]): string | null {
  return packageManagerFrom(install) ?? packageManagerFrom(checks[0])
}

function branchProblem(value: string, blank: ProblemKey): ProblemKey | null {
  if (value === '') return blank
  return isSafeRef(value) ? null : 'unsafe-branch'
}

export type FormProblems = Readonly<Partial<Record<ProblemField, ProblemKey>>>

export type FormOutcome =
  | { readonly ok: true; readonly form: AdoptForm }
  | { readonly ok: false; readonly problems: FormProblems; readonly checkRows: readonly number[] }

/** Problems are keys, never sentences: `copy.ts` words them. */
export function formOf(draft: AdoptDraft, prefill: AdoptPrefill): FormOutcome {
  const integration = draft.integration.trim()
  const production = draft.production.trim()
  const checkRows = blankRunRows(draft.checks)

  const productionProblem = draft.setup === 'one' ? null : (branchProblem(production, 'blank-production') ?? (production === integration ? 'same-branch' : null))
  const entries: readonly (readonly [ProblemField, ProblemKey | null])[] = [
    ['repo', prefill.repo === null ? 'no-github-origin' : null],
    ['integration', branchProblem(integration, 'blank-integration')],
    ['production', productionProblem],
    ['checks', checkRows.length > 0 ? 'blank-check' : null],
    ['team', draft.tracker === 'linear' && draft.team === null ? 'no-team' : null],
  ]
  const problems: FormProblems = Object.fromEntries(entries.filter((entry) => entry[1] !== null))

  if (Object.keys(problems).length > 0 || prefill.repo === null) return { ok: false, problems, checkRows }

  const install = draft.install.trim()
  const checks = checksOf(draft.checks)
  return {
    ok: true,
    form: {
      repo: prefill.repo,
      tracker: draft.tracker,
      ticketPrefix: draft.tracker === 'linear' ? draft.team : null,
      integration,
      production: draft.setup === 'one' ? null : production,
      packageManager: packageManagerOf(
        install,
        checks.map((check) => check.run),
      ),
      bootstrap: install === '' ? [] : [install],
      checks,
      modules: draft.modules,
    },
  }
}

export type LabelsPlan =
  | { readonly kind: 'create'; readonly names: readonly string[] }
  | { readonly kind: 'none' }
  | { readonly kind: 'unknown' }

export interface ConfirmModel {
  readonly labels: LabelsPlan
  readonly confirm: 'create-and-open' | 'open' | 'linear'
}

/** GitHub's label names are the lowercase defaults; Linear shows them capitalised, matched case-insensitively. */
function inCasing(names: readonly string[], tracker: Tracker): readonly string[] {
  const vocabulary = resolveDisplayVocabulary({ tracker }).labels
  return names.map((name) => vocabulary.find((label) => label.name.toLowerCase() === name.toLowerCase())?.name ?? name)
}

export function confirmModel(labels: AdoptionInspection['labels'], tracker: Tracker): ConfirmModel {
  const confirm = tracker === 'linear' ? 'linear' : undefined
  if (labels === null) return { labels: { kind: 'unknown' }, confirm: confirm ?? 'create-and-open' }
  if (labels.missing.length === 0) return { labels: { kind: 'none' }, confirm: confirm ?? 'open' }
  return { labels: { kind: 'create', names: inCasing(labels.missing, tracker) }, confirm: confirm ?? 'create-and-open' }
}

/** The draft's team, else the only team the key can see. */
export function teamOf(draft: Pick<AdoptDraft, 'team'>, teams: readonly { readonly key: string }[]): string | null {
  if (draft.team !== null) return draft.team
  const [only] = teams
  return teams.length === 1 && only !== undefined ? only.key : null
}

export type LinearGate =
  | { readonly kind: 'ready' }
  | { readonly kind: 'blocked'; readonly reason: 'no-key' | 'no-team' | 'checking' | 'unreachable' }

/** The same stop rule as the action's `linearStop`: only an unreachable team or key blocks, a state of the wrong type doesn't. */
export function linearGate(input: { readonly keyResolves: boolean; readonly team: string | null; readonly reply: ActionOutput<'linear.setup'> | undefined }): LinearGate {
  const { keyResolves, team, reply } = input
  if (!keyResolves) return { kind: 'blocked', reason: 'no-key' }
  if (team === null) return { kind: 'blocked', reason: 'no-team' }
  if (reply === undefined) return { kind: 'blocked', reason: 'checking' }
  if (!reply.ok) return { kind: 'blocked', reason: 'unreachable' }
  const { result } = reply
  if (result.kind === 'unavailable') return { kind: 'blocked', reason: 'unreachable' }
  if (result.kind === 'failed' && result.problems.some((problem) => problem.kind === 'key' || problem.kind === 'team-not-found')) return { kind: 'blocked', reason: 'unreachable' }
  return { kind: 'ready' }
}

export interface LinearPlan {
  readonly team: string
  readonly create: { readonly states: readonly string[]; readonly labels: readonly string[] }
  readonly existing: readonly string[]
  readonly totals: { readonly states: number; readonly labels: number }
}

/** What confirming does in Linear: the missing names are created, every other name in the vocabulary is already there. */
export function linearPlan(result: LinearSetupResult | undefined): LinearPlan | null {
  if (result === undefined || result.kind === 'unavailable') return null
  const { creatable } = setupModel(result)
  const missing = [...creatable.states, ...creatable.labels].map((name) => name.toLowerCase())
  const vocabulary = resolveDisplayVocabulary({ tracker: 'linear' }).labels
  return {
    team: result.team,
    create: creatable,
    existing: vocabulary.map((label) => label.name).filter((name) => !missing.includes(name.toLowerCase())),
    totals: { states: vocabulary.filter((label) => !LABEL_MAP_KEYS.includes(label.key)).length, labels: vocabulary.filter((label) => LABEL_MAP_KEYS.includes(label.key)).length },
  }
}
