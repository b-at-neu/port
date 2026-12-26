// Every pure string the Repositories screens render. No DOM here.
import type { AppliedOverride, RepoDiagnostic, RepoProblem } from '@/utils/repos'
import type { LabelSource, VocabularyProblem, VocabularyVerdict } from '@/utils/labels/vocabulary'
import type { OpenConfigResult } from '@/types/adoption'

export function problemCopy(problem: RepoProblem): string {
  switch (problem.kind) {
    case 'directory-missing':
      return "That folder is gone. It may have moved, or be on a drive that isn't mounted."
    case 'not-a-git-repository':
      return "Not a git repository. Pick the repository's root folder."
    case 'not-port-managed':
      return problem.carriedBy.length > 0
        ? `Not port-managed on ${problem.ref}. ${problem.carriedBy.join(', ')} carry the harness — merge one into the default branch, then rescan.`
        : "Not port-managed. There's no .claude/port.config.json on any branch here. Adopt it from its page in Settings › Repositories."
    case 'config-ref-unreadable':
      return `Can't read the default branch at origin/HEAD — ${problem.message}. Stage agents read their config there, so port won't act on this repository until it can. Run \`git fetch origin\` in it, then rescan.`
    case 'config-malformed':
      return `.claude/port.config.json isn't valid JSON — ${problem.message}.`
    case 'config-invalid':
      return `.claude/port.config.json has no usable repo: ${problem.violations[0]?.message ?? 'invalid'}. Every GitHub query is scoped to it, so nothing can be read until it's set.`
    case 'config-unreadable':
      return `Can't read .claude/port.config.json — ${problem.message}.`
    case 'effective-config-unreadable':
      return problem.file === 'CLAUDE.md'
        ? `Can't read CLAUDE.md — ${problem.message}. Its port-overrides block can rename labels and change gates, so this app won't act on this repository until it can read it.`
        : `Can't read ${problem.file} — ${problem.message}. It names the check the approval gate excuses, so this app won't act on this repository until it can read it.`
  }
}

// The list row's own short problem label — problemCopy above stays the
// long sentence shown on the per-repo Overview tab.
export function problemLabel(problem: RepoProblem): string {
  switch (problem.kind) {
    case 'directory-missing':
      return 'Folder missing'
    case 'not-a-git-repository':
      return 'Not a git repo'
    case 'not-port-managed':
      return 'Not port-managed'
    case 'config-malformed':
    case 'config-invalid':
      return 'Config invalid'
    case 'config-unreadable':
    case 'config-ref-unreadable':
    case 'effective-config-unreadable':
      return 'Config unreadable'
  }
}

export const STACKING_DELETE_BRANCH_WARNING = 'Stacking is on, but this repository keeps head branches after a merge. Turn on “Automatically delete head branches” in GitHub’s settings — otherwise a stacked pull request isn’t retargeted when the one below it merges.'

export function diagnosticCopy(diagnostic: RepoDiagnostic): string {
  switch (diagnostic.kind) {
    case 'permissions-missing':
      return 'No .claude/settings.json on the default branch — stage agents would auto-deny every command.'
    case 'permissions-empty':
      return 'No permissions.allow on the default branch — stage agents would auto-deny every command.'
    case 'folder-untrusted':
      return 'Claude Code hasn’t trusted this folder, so stage agents would ignore its allow rules and deny every command. Run claude once in the repository and accept the trust prompt.'
    case 'schema-violations': {
      const first = diagnostic.violations[0]
      return `Config doesn't match the schema in ${diagnostic.violations.length} place(s): ${first ? `${first.path} ${first.message}` : ''}. Reading it anyway, with defaults for those fields.`
    }
    case 'git-unavailable':
      return "Couldn't run git, so branch checks were skipped."
    case 'legacy-label-overrides':
      return `Old label names in config. .claude/port.config.json renames labels from the old set (${diagnostic.keys.join(', ')}). They still apply here. Review the upgrade card on this repository's Overview to move it to the new labels.`
    case 'override-refused':
      return `CLAUDE.md override refused: ${diagnostic.line} — ${diagnostic.reason}. The port value stands.`
  }
}

// An array is comma-joined, null is none, undefined is unset — never the
// literal word undefined.
function portDefaultCopy(portDefault: AppliedOverride['portDefault']): string {
  if (portDefault === undefined) return 'unset'
  if (portDefault === null) return 'none'
  if (Array.isArray(portDefault)) return portDefault.join(', ')
  return String(portDefault)
}

export type RegistryErrorReason = 'unreadable' | 'malformed' | 'unsupported-version'

export const REPO_INVOKE_ERROR = "Couldn't reach the main process to read the repository list."
export const NOT_READ_YET = 'Not read yet. port reads it on the next poll.'
export const NOT_REGISTERED = "That repository isn't registered."
export const OPEN_REPOSITORIES = 'Open Repositories'
export const REMOVE_REPOSITORY = 'Remove repository'
export const REMOVE_DESCRIPTION = 'port stops its pipeline and stops reading it. The folder, its tickets and its pull requests stay as they are, and you can add it again.'

export function removeTitle(name: string): string {
  return `Remove ${name} from port?`
}

export function removingCopy(name: string): string {
  return `Removing ${name}…`
}

interface RegistryBanner {
  readonly path: string
  readonly reason: RegistryErrorReason
}

export function registryBannerCopy(banner: RegistryBanner): string {
  const reason = banner.reason === 'unreadable' ? "couldn't be read" : banner.reason === 'malformed' ? "isn't valid JSON" : 'was written by a newer version of Port'
  return `Your repository list at ${banner.path} ${reason}. Nothing was changed — fix or delete that file and rescan.`
}

// --- Overview → Labels -------------------------------------------------

// The verdict line's own sentence, by `VocabularyVerdict`.
export function verdictCopy(verdict: VocabularyVerdict, total: number, missing: number, unverifiedReason: string | undefined): string {
  switch (verdict) {
    case 'verified':
      return `All ${String(total)} labels exist on GitHub.`
    case 'partial':
      return `${String(missing)} of ${String(total)} labels are missing on GitHub.`
    case 'mis-resolved':
      return `None of the ${String(total)} labels this config resolves exist on GitHub. Create them, or check \`labels\` and \`states\` in .claude/port.config.json and the CLAUDE.md overrides.`
    case 'unverified':
      return `Couldn't check labels on GitHub — ${unverifiedReason ?? 'unknown reason'}.`
  }
}

export const CREATE_LABELS_BUTTON = 'Create missing labels'
export const CREATE_LABELS_CONFIRM = 'Create labels'
export const CREATE_LABELS_CANCEL = 'Cancel'
export const CREATING_LABELS = 'Creating labels on GitHub…'
export const CREATE_LABELS_DESCRIPTION = "port creates the missing labels on GitHub with their default colours. Existing labels aren't changed."
export const CREATE_LABELS_REFUSED = "This repository isn't ready, so no labels were created."

export function createLabelsTitle(count: number, repo: string): string {
  return `Create ${String(count)} labels on ${repo}?`
}

export function labelsCreatedCopy(count: number, repo: string): string {
  return `Created ${String(count)} labels on ${repo}.`
}

export function labelsUnreadableCopy(problem: string): string {
  return `Couldn't check which labels exist on GitHub (${problem}), so none were created.`
}

export function labelsFailedCopy(created: readonly string[], message: string): string {
  const lead = created.length === 0 ? '' : `Created ${created.join(', ')}. `
  return `${lead}${message}`
}

// `LabelSource`'s own values are already the exact display strings.
export function labelSourceCopy(source: LabelSource): string {
  return source
}

export function vocabularyProblemCopy(problem: VocabularyProblem): string {
  switch (problem.kind) {
    case 'unknown-key':
      return `'${problem.key}' in the config isn't a known label key.`
    case 'invalid-override':
      return `${problem.key} is ${JSON.stringify(problem.value)}, not a non-empty string — the default name stands.`
    case 'collision':
      return `${problem.keys.join(', ')} all resolve to the name '${problem.name}' — only one can match on GitHub.`
    case 'case-mismatch':
      return `labels.${problem.key} resolves to '${problem.resolved}', but GitHub has it as '${problem.actual}'.`
  }
}

// --- Entry: bar, sections, rows ----------------------------------------

export const READ_ONLY_BAR = 'Read-only here. The source is .claude/port.config.json.'
export const UPDATE_CONFIG = 'Update config'
export const ADD_REPOSITORY = 'Add repository…'
export const RESCAN = 'Rescan'
export const ADD_REPOSITORY_EMPTY = 'Add repository'
export const REPOSITORIES_EMPTY = 'Add a port-managed repository to see its pipeline.'
export const NOT_SET = 'Not set'
export const NO_CHECKS = 'No checks configured'
export const NO_PRODUCTION_BRANCH = 'None (single-branch mode)'

export const EDIT_CHECKS = 'Edit checks'
export const SAVE_CHECKS = 'Save and open PR'
export const CANCEL = 'Cancel'
export const INSTALL = 'Install'
export const NOTHING_TO_INSTALL = 'Nothing to install'
export const NO_FIX = 'None'
export const SAVE_UNCHANGED = 'Change a check first.'
export const SAVE_BLANK_RUN = 'Fix the checks marked below first.'
export const OPEN_CONFIG_PR_CONFIRM = 'Open config PR'
export const OPEN_PR = 'Open PR'

export const installLabel = (n: number): string => `${INSTALL} ${String(n)}`
export const checksConfirmTitle = (repo: string): string => `Open a config PR for ${repo}'s checks?`
export const checksConfirmDescription = (integration: string): string =>
  `port opens a PR into ${integration} that replaces commands.checks in .claude/port.config.json. Your checkout isn't touched. The new checks apply once the PR is merged.`

export const checksProposedToast = (number: number, repo: string): string => `Opened config PR#${String(number)}. Merge it to change ${repo}'s checks.`
export const checksAlreadyProposedToast = (number: number): string => `Config PR#${String(number)} for checks is already open. Merge or close it first.`
export const checksAlreadySetToast = (integration: string): string => `${integration} already has these checks.`
export const checksStaleToast = (integration: string): string => `Checks changed on ${integration}. Pull, then edit again.`
export const checksUnparseableToast = (integration: string): string => `.claude/port.config.json isn't valid JSON on ${integration}. Fix it there first.`
export const checksInvalidToast = (message: string): string => `These checks wouldn't validate: ${message}`
export const checksFailedToast = (message: string): string => `Couldn't open the config PR: ${message}`

// --- port app section --------------------------------------------------

export const PORT_APP_SECTION_TITLE = 'port app'
export const PORT_APP_CHECK_AGAIN = 'Check again'
export const PORT_APP_INSTALL = 'Install on GitHub'
export const PORT_APP_INSTALL_DISABLED_TOOLTIP = "port couldn't get an install link — try Check again."
export const PORT_APP_ORG_NOTE = 'An organization repository may need an owner to approve the install.'
export const PORT_APP_INVOKE_ERROR = "Couldn't reach the main process to check the port app."
export const portAppCheckedLine = (ago: string): string => `Checked ${ago}`

export function repositoriesCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'repository' : 'repositories'}`
}

export function entryToggleLabel(name: string, collapsed: boolean): string {
  return `${collapsed ? 'Expand' : 'Collapse'} ${name}`
}

export const SECTION_TITLE = {
  tracker: 'Tracker',
  branches: 'Branches',
  models: 'Models',
  gates: 'Gates & Limits',
  commands: 'Commands & Docs',
  labels: 'Labels',
  upgrade: 'Upgrade',
  maintenance: 'Maintenance',
  overrides: 'CLAUDE.md Overrides',
} as const

export const ROW_LABEL = {
  integration: 'Integration branch',
  production: 'Production branch',
  plan: 'Plan',
  planLight: 'Light plan',
  impl: 'Implementation',
  review: 'Review',
  revise: 'Revision',
  reviewCycleCap: 'Review cycle cap',
  approvalGate: 'Approval gate',
  release: 'Release',
  scope: 'Scope',
  budgetGate: 'Budget gate',
  stacking: 'Stacking',
  concurrency: 'Concurrency threshold',
  checks: 'Checks',
  design: 'Design standards',
  tracker: 'Tickets from',
  logs: 'Logs',
  folder: 'Folder',
} as const

export const ROW_HELPER = {
  budgetGate: 'On when the config sets a wall-clock budget.',
  stacking: 'Recommend stacking a pull request on the one below it, and wait for your approval.',
  concurrency: 'Shared files an in-flight ticket may overlap before one waits.',
} as const

// "Set in CLAUDE.md: <reason> (port default: <x>)" — the override's own explanation under its row.
export function overrideHelperCopy(override: AppliedOverride): string {
  return `Set in CLAUDE.md: ${override.reason} (port default: ${portDefaultCopy(override.portDefault)})`
}

export function overrideValueCopy(override: AppliedOverride): string {
  return `${override.path} = ${String(override.value)}`
}

export const OPEN_CONFIG_FILE_FAILED = "Couldn't open .claude/port.config.json"

export function openConfigFailureCopy(result: OpenConfigResult & { readonly ok: false }): string {
  switch (result.kind) {
    case 'not-registered':
      return `${OPEN_CONFIG_FILE_FAILED}: ${NOT_REGISTERED}`
    case 'missing':
      return `${OPEN_CONFIG_FILE_FAILED}: there is no file at ${result.path}.`
    case 'open-failed':
      return `${OPEN_CONFIG_FILE_FAILED}: ${result.message}.`
  }
}

export const LOGS_HELPER = "This repository's audit log."
export const OPEN_LOGS = 'Open logs'
export const REMOVE_HELPER = 'port stops its pipeline for this repository. Nothing on disk or on GitHub is deleted.'

// --- Entry banners and bar ---------------------------------------------

export const UPDATE_PORT = 'Update port'
export const ADD_KEY = 'Add key'
export const ADOPT_REPOSITORY = 'Adopt repository'
export const OPEN_CONFIG_FILE = 'Open config file'
export const LINEAR_KEY_MISSING = "The Linear API key is missing. This repository can't run until you add one."
export const UPDATE_CONFIG_UP_TO_DATE = 'Config is up to date.'
export const UPDATE_CONFIG_NO_VERSION = "This config doesn't say which port version wrote it, so there is nothing to upgrade from."
export const UPDATE_CONFIG_NEWER_PORT = 'This config needs a newer port. Update port first.'
export const UPDATE_CONFIG_PLAN_LOADING = 'Checking what the upgrade would change…'
export const UPDATE_CONFIG_PLAN_UNREADABLE = "Couldn't work out what the upgrade would change."

export function updatePortNotice(name: string): string {
  return `${name}'s config needs a newer port. Update port to run it.`
}

export function updateConfigOpenPr(pr: number): string {
  return `PR #${String(pr)} already makes this upgrade.`
}

