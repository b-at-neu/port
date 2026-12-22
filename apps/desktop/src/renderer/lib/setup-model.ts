// The Set up port checklist's own `(preflight, probe, gh, identity, repos) → display
// model` — the launch redirect reuses `complete` directly, so the two can never disagree.
import type { RuntimeDiagnosis, RuntimePreflight, RuntimeProbe } from '@/types/runtime'
import { RUNTIME_API_KEY_NOTE, RUNTIME_COPY } from '@/renderer/lib/runtime-copy'
import { PILL_LABEL } from '@/renderer/lib/runtime-model'
import type { GhStackExtension, GhStatus } from '@/types/gh'
import type { ReposListResponse } from '@/types/ipc'
import type { RepositoryEntry } from '@/utils/repos'
import type { IdentityStatus } from '@/types/identity'
import type { QueryState, SetupAction, SetupStep } from '@/types/setup'
import {
  ADD_REPOSITORY,
  CHECK_AGAIN,
  COULDNT_CHECK,
  DONE,
  FOUND,
  foundBody,
  GH_INSTALLED,
  GH_MISSING,
  GH_STACK_INSTALL_COMMAND,
  GH_STACK_INSTALLED,
  GH_STACK_MISSING_PREFIX,
  GH_STACK_MISSING_SUFFIX,
  GH_STACK_UNKNOWN,
  GH_UNKNOWN,
  NEEDS_YOU,
  PICK_FOLDER,
  repoSummaryText,
  SETUP_UNREACHABLE,
  TEST_SIGN_IN,
  verifiedBody,
} from '@/renderer/lib/setup-copy'

export const CHECKLIST_STEP_IDS = ['claude-install', 'claude-sign-in', 'gh-install', 'github-sign-in', 'gh-stack', 'repo'] as const
export type ChecklistStepId = (typeof CHECKLIST_STEP_IDS)[number]

/** `blockedBy` holds the 1-based numbers of the earlier steps this one still waits on. */
export interface ChecklistStep {
  readonly id: ChecklistStepId
  readonly done: boolean
  readonly blockedBy: readonly number[]
}

export interface SetupModel {
  readonly claude: SetupStep
  readonly claudeApiKeyNote: string | null
  /** gh install only — the sign-in step is driven by the GithubSignIn component. */
  readonly gh: SetupStep
  readonly ghStack: SetupStep
  readonly repo: SetupStep
  readonly steps: readonly ChecklistStep[]
  readonly complete: boolean
}

const CLAUDE_NOT_INSTALLED: readonly RuntimeDiagnosis[] = ['cli-missing', 'bundled-fallback', 'cli-unusable']

// An unread query is never a done step.
function stepsOf(
  preflight: QueryState<RuntimePreflight>,
  probe: RuntimeProbe | null,
  gh: QueryState<GhStatus>,
  identity: IdentityStatus | null,
  stack: QueryState<GhStackExtension>,
  repos: QueryState<ReposListResponse>,
): readonly ChecklistStep[] {
  const diagnosis = probe?.diagnosis ?? preflight.data?.diagnosis
  const done: Record<ChecklistStepId, boolean> = {
    'claude-install': diagnosis !== undefined && !CLAUDE_NOT_INSTALLED.includes(diagnosis),
    'claude-sign-in': diagnosis === 'verified' || diagnosis === 'unverified',
    'gh-install': gh.data !== undefined && gh.data.kind !== 'missing',
    'github-sign-in': identity?.kind === 'signed-in',
    'gh-stack': stack.data?.kind === 'installed',
    repo: repos.data?.ok === true && repos.data.repositories.length > 0,
  }
  const waitsOn = (id: ChecklistStepId): readonly ChecklistStepId[] => {
    if (id === 'claude-sign-in') return ['claude-install']
    if (id === 'github-sign-in' || id === 'gh-stack') return ['gh-install']
    if (id === 'repo') return CHECKLIST_STEP_IDS.slice(0, CHECKLIST_STEP_IDS.indexOf('repo'))
    return []
  }
  return CHECKLIST_STEP_IDS.map((id) => ({
    id,
    done: done[id],
    blockedBy: waitsOn(id).filter((dep) => !done[dep]).map((dep) => CHECKLIST_STEP_IDS.indexOf(dep) + 1),
  }))
}

const LOADING_STEP: SetupStep = { state: 'loading', pillStatus: 'idle', pillLabel: '', title: '', body: '', bodyCommand: null, bodySuffix: '', detail: null, action: null }
const UNREACHABLE_ACTION: SetupAction = { label: CHECK_AGAIN, kind: 'check-again' }

function unreachableStep(message: string): SetupStep {
  return { state: 'unreachable', pillStatus: 'danger', pillLabel: COULDNT_CHECK, title: COULDNT_CHECK, body: message, bodyCommand: null, bodySuffix: '', detail: null, action: UNREACHABLE_ACTION }
}

function claudeStep(preflight: QueryState<RuntimePreflight>, probe: RuntimeProbe | null): SetupStep {
  if (preflight.status === 'pending') return LOADING_STEP
  if (preflight.status === 'error' || preflight.data === undefined) {
    return unreachableStep(SETUP_UNREACHABLE)
  }

  const data = preflight.data
  const diagnosis = probe?.diagnosis ?? data.diagnosis

  if (diagnosis === 'verified' && probe !== null) {
    return {
      state: 'done',
      pillStatus: 'success',
      pillLabel: PILL_LABEL.verified,
      title: PILL_LABEL.verified,
      body: verifiedBody(probe.elapsedMs),
      bodyCommand: null,
      bodySuffix: '',
      detail: null,
      action: null,
    }
  }

  if (diagnosis === 'unverified') {
    return {
      state: 'done',
      pillStatus: 'success',
      pillLabel: FOUND,
      title: FOUND,
      body: foundBody(data.version?.raw ?? null, data.executable !== null ? data.executable.path : null),
      bodyCommand: null,
      bodySuffix: '',
      detail: null,
      action: { label: TEST_SIGN_IN, kind: 'test' },
    }
  }

  const copy = RUNTIME_COPY[diagnosis]
  const detail = probe?.detail ?? data.detail
  return {
    state: 'failed',
    pillStatus: 'danger',
    pillLabel: PILL_LABEL[diagnosis],
    title: copy.title,
    body: copy.body,
    bodyCommand: null,
    bodySuffix: '',
    detail,
    action: UNREACHABLE_ACTION,
  }
}

function needsYouStep(body: string, bodyCommand: string | null, bodySuffix: string, action: SetupAction): SetupStep {
  return { state: 'needs-you', pillStatus: 'attention', pillLabel: NEEDS_YOU, title: NEEDS_YOU, body, bodyCommand, bodySuffix, detail: null, action }
}

function doneStep(body: string): SetupStep {
  return { state: 'done', pillStatus: 'success', pillLabel: DONE, title: DONE, body, bodyCommand: null, bodySuffix: '', detail: null, action: null }
}

/** gh-install only: done whenever gh is present, regardless of sign-in state. */
function ghStep(gh: QueryState<GhStatus>): SetupStep {
  if (gh.status === 'pending') return LOADING_STEP
  if (gh.status === 'error' || gh.data === undefined) return unreachableStep(SETUP_UNREACHABLE)

  const status = gh.data
  if (status.kind === 'missing') return needsYouStep(GH_MISSING, null, '', UNREACHABLE_ACTION)
  if (status.kind === 'signed-in' || status.kind === 'signed-out') return doneStep(GH_INSTALLED)
  return { state: 'unreachable', pillStatus: 'danger', pillLabel: COULDNT_CHECK, title: COULDNT_CHECK, body: GH_UNKNOWN, bodyCommand: null, bodySuffix: '', detail: status.message, action: UNREACHABLE_ACTION }
}

function ghStackStep(stack: QueryState<GhStackExtension>): SetupStep {
  if (stack.status === 'pending') return LOADING_STEP
  if (stack.status === 'error' || stack.data === undefined) return unreachableStep(SETUP_UNREACHABLE)

  const result = stack.data
  if (result.kind === 'installed') return doneStep(GH_STACK_INSTALLED)
  if (result.kind === 'missing') return needsYouStep(GH_STACK_MISSING_PREFIX, GH_STACK_INSTALL_COMMAND, GH_STACK_MISSING_SUFFIX, UNREACHABLE_ACTION)
  if (result.kind === 'gh-missing') return needsYouStep(GH_MISSING, null, '', UNREACHABLE_ACTION)
  return { state: 'unreachable', pillStatus: 'danger', pillLabel: COULDNT_CHECK, title: COULDNT_CHECK, body: GH_STACK_UNKNOWN, bodyCommand: null, bodySuffix: '', detail: result.message, action: UNREACHABLE_ACTION }
}

function repoSummary(repositories: readonly RepositoryEntry[]): string {
  const first = repositories[0]
  if (first === undefined) return ''
  return repoSummaryText('config' in first ? first.config.repo : first.displayName, repositories.length - 1)
}

function repoStep(repos: QueryState<ReposListResponse>): SetupStep {
  if (repos.status === 'pending') return LOADING_STEP
  if (repos.status === 'error' || repos.data === undefined || !repos.data.ok) {
    return unreachableStep(SETUP_UNREACHABLE)
  }

  if (repos.data.repositories.length === 0) return needsYouStep(PICK_FOLDER, null, '', { label: ADD_REPOSITORY, kind: 'add-repository' })

  return doneStep(repoSummary(repos.data.repositories))
}

/** `complete` is every step at `done` — a query in `error` is never `done`. */
export function setupModel(
  preflight: QueryState<RuntimePreflight>,
  probe: RuntimeProbe | null,
  gh: QueryState<GhStatus>,
  identity: IdentityStatus | null,
  stack: QueryState<GhStackExtension>,
  repos: QueryState<ReposListResponse>,
): SetupModel {
  const claude = claudeStep(preflight, probe)
  const ghResult = ghStep(gh)
  const ghStack = ghStackStep(stack)
  const repo = repoStep(repos)
  const steps = stepsOf(preflight, probe, gh, identity, stack, repos)
  return {
    claude,
    claudeApiKeyNote: probe?.apiKeyInEnvironment ?? false ? RUNTIME_API_KEY_NOTE : null,
    gh: ghResult,
    ghStack,
    repo,
    steps,
    complete: steps.every((s) => s.done),
  }
}
