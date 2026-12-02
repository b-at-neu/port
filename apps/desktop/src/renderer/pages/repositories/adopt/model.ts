// Pure: the adopt form's draft, its validation, and what the confirm dialog says it will do.
import type { AdoptionInspection, AdoptPrefill } from '@/types/adoption'
import { isSafeRef } from '@/utils/adoption'
import type { AdoptForm } from '@/utils/adoption'

export type BranchSetup = 'two' | 'one'

export interface AdoptDraft {
  readonly setup: BranchSetup
  readonly integration: string
  /** Kept while the setup is One branch, so switching back restores it. */
  readonly production: string
  readonly install: string
  readonly checks: readonly string[]
  readonly modules: AdoptForm['modules']
}

export type ProblemField = 'repo' | 'integration' | 'production' | 'checks'

export type ProblemKey = 'blank-integration' | 'unsafe-branch' | 'blank-production' | 'same-branch' | 'blank-check' | 'no-github-origin'

const PACKAGE_MANAGERS: readonly string[] = ['npm', 'pnpm', 'yarn', 'bun']

export function draftOf(prefill: AdoptPrefill): AdoptDraft {
  return {
    setup: prefill.production === null ? 'one' : 'two',
    integration: prefill.integration,
    production: prefill.production ?? '',
    install: prefill.bootstrap[0] ?? '',
    checks: prefill.checks.map((check) => check.run),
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
  const checks = draft.checks.map((check) => check.trim())
  const checkRows = checks.flatMap((check, index) => (check === '' ? [index] : []))

  const productionProblem = draft.setup === 'one' ? null : (branchProblem(production, 'blank-production') ?? (production === integration ? 'same-branch' : null))
  const entries: readonly (readonly [ProblemField, ProblemKey | null])[] = [
    ['repo', prefill.repo === null ? 'no-github-origin' : null],
    ['integration', branchProblem(integration, 'blank-integration')],
    ['production', productionProblem],
    ['checks', checkRows.length > 0 ? 'blank-check' : null],
  ]
  const problems: FormProblems = Object.fromEntries(entries.filter((entry) => entry[1] !== null))

  if (Object.keys(problems).length > 0 || prefill.repo === null) return { ok: false, problems, checkRows }

  const install = draft.install.trim()
  return {
    ok: true,
    form: {
      repo: prefill.repo,
      tracker: 'github',
      ticketPrefix: null,
      integration,
      production: draft.setup === 'one' ? null : production,
      packageManager: packageManagerOf(install, checks),
      bootstrap: install === '' ? [] : [install],
      checks: checks.map((run) => ({ run, fix: null })),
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
  readonly confirm: 'create-and-open' | 'open'
}

export function confirmModel(labels: AdoptionInspection['labels']): ConfirmModel {
  if (labels === null) return { labels: { kind: 'unknown' }, confirm: 'create-and-open' }
  if (labels.missing.length === 0) return { labels: { kind: 'none' }, confirm: 'open' }
  return { labels: { kind: 'create', names: labels.missing }, confirm: 'create-and-open' }
}
