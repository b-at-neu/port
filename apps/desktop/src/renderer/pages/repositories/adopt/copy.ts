// Every string the adopt page renders. No DOM here.
import type { ActionToast } from '@/types/toast'
import type { AdoptCreated, AdoptResult } from '@/types/adoption'
import type { ProblemKey } from '@/renderer/pages/repositories/adopt/model'

export const ADOPT_BUTTON = 'Adopt…'
export const ADOPTING = 'Adopting…'
export const TRY_AGAIN = 'Try again'
export const RESCAN = 'Rescan'
export const ADD_CHECK = 'Add check'
export const REMOVE_CHECK = 'Remove check'
export const FIX_FIELDS_FIRST = 'Fix the fields marked below first.'
export const NO_GITHUB_ORIGIN = "This checkout's `origin` isn't a GitHub repository, so port can't adopt it. Point `origin` at GitHub, then rescan."
export const ALREADY_MANAGED = 'port already manages this repository on its default branch. Rescan to open it.'
export const INSTALL_PLACEHOLDER = 'Nothing to install'
export const NO_RELEASE_BRANCH = 'Only used with two branches.'
export const NO_RELEASE_WITHOUT_BRANCH = 'Releases need a release branch.'

export const introOf = (repo: string): string => `Pre-filled from ${repo}'s default branch. Check each value, then adopt.`
export const adoptTitle = (repo: string): string => `Adopt ${repo}?`
export const adoptingToast = (repo: string): string => `Adopting ${repo}…`

export const CARD_TITLES = { branches: 'Branches', features: 'Pipeline features', tickets: 'Tickets', commands: 'Commands agents run' } as const

export const FIELD_LABELS = {
  setup: 'Branch setup',
  integration: 'Where PRs merge',
  production: 'Release branch',
  approvalGate: 'Approval gate',
  release: 'Release',
  scope: 'Scope',
  tracker: 'Tracker',
  repository: 'Repository',
  install: 'Install',
  checks: 'Checks before push',
} as const

export const FIELD_TIPS: Readonly<Record<keyof typeof FIELD_LABELS, string>> = {
  setup: 'Two branches: PRs merge into one branch, and a release promotes it to another. One branch: PRs merge into the branch you ship from.',
  integration: "The branch every ticket's PR targets. Agents start their work from it.",
  production: 'The branch a release promotes the Where PRs merge branch into, such as `main`. Only used with two branches.',
  approvalGate: 'Adds a CI check that blocks merging until the PR is approved. Leave it off unless a branch ruleset requires the check.',
  release: 'Offers the release flow, which promotes Where PRs merge to the Release branch and publishes a tagged release.',
  scope: 'Offers scoping, which breaks a large feature into an epic with ordered tickets.',
  tracker: "Where port reads and writes this repository's tickets. With Linear, PRs still carry port's labels on GitHub.",
  repository: "The GitHub repository port reads tickets from and opens PRs on, taken from this checkout's `origin`.",
  install: 'Runs once in each fresh worktree before an agent starts, usually the dependency install. Leave it empty if nothing needs installing.',
  checks: 'Commands agents run in order before they open a PR. Each one must pass.',
}

export const SETUP_OPTIONS = { two: 'Two branches', one: 'One branch' } as const
export const TRACKER_OPTIONS = { github: 'GitHub issues', linear: 'Linear' } as const

export const GATE_COPY = {
  'no-key': 'Save a Linear API key first.',
  'no-team': 'Choose a Linear team.',
  checking: 'Waiting for the Linear setup check.',
} as const

export const unreachableTeam = (team: string): string => `port can't reach team ${team} in Linear. Fix the setup check first.`
export const ticketKeyHint = (team: string | null): string => (team === null ? "Ticket keys use the team's key, such as ENG-123." : `Ticket keys look like ${team}-123.`)

export const PROBLEM_COPY: Readonly<Record<ProblemKey, string>> = {
  'blank-integration': 'Name the branch PRs merge into.',
  'unsafe-branch': 'Use only letters, digits, `.`, `_`, `-` and `/`.',
  'blank-production': 'Name the release branch, or choose One branch.',
  'same-branch': 'The release branch has to differ from Where PRs merge.',
  'blank-check': 'Enter a command, or remove this check.',
  'no-github-origin': NO_GITHUB_ORIGIN,
  'no-team': GATE_COPY['no-team'],
}

export const BLANK_CHECK = PROBLEM_COPY['blank-check']

export const createdNow = (count: number): string => `Created on GitHub now: ${String(count)} label${count === 1 ? '' : 's'}`
export const nothingToCreate = (total: number): string => `Nothing to create on GitHub: all ${String(total)} labels exist.`
export const unknownLabels = (total: number): string => `Created on GitHub now: whichever of the ${String(total)} labels are missing. port checks GitHub again before it creates any.`
export const prLine = (integration: string, branch: string): string => `One PR into \`${integration}\`, on branch \`${branch}\`, adds port's config and the permissions, \`.gitignore\` entries and CI workflows the repository still needs.`
export const NEXT_STEPS = "You merge the PR. port never merges it and never touches your checkout. Once it's merged, fetch, and port picks the repository up."
export const CONFIRM_CREATE_AND_OPEN = 'Create labels and open PR'
export const CONFIRM_OPEN = 'Open PR'
export const CONFIRM_LINEAR = 'Set up Linear and open PR'

const plural = (count: number, noun: string): string => `${String(count)} ${noun}${count === 1 ? '' : 's'}`
const listOf = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`)

export const inLinearNow = (team: string): string => `In Linear, team ${team}, now:`
export const createsStates = (names: readonly string[]): string => `Creates ${plural(names.length, 'workflow state')}: ${names.join(', ')}`
export const createsLabels = (names: readonly string[]): string => `Creates ${plural(names.length, 'label')}: ${names.join(', ')}`
export const alreadyThere = (names: readonly string[]): string => `Already there: ${listOf(names)}. port renames nothing.`
export const nothingInLinear = (states: number, labels: number): string => `Nothing to create: all ${String(states)} workflow states and ${String(labels)} labels exist. port renames nothing.`
export const GITHUB_LABELS_TOO = "PRs carry port's labels on GitHub, so they're needed there too."

/** What a result created, in the order it happened: GitHub labels, then Linear. */
function createdLine(created: AdoptCreated): string | null {
  const github = created.githubLabels.length === 0 ? null : `${plural(created.githubLabels.length, 'label')} on GitHub`
  const linear = created.linear.length === 0 ? null : `${created.linear.join(', ')} in Linear`
  const parts = [github, linear].filter((part) => part !== null)
  return parts.length === 0 ? null : `Created ${parts.join(' and ')}.`
}

const toast = (tone: ActionToast['tone'], title: string, description: string | null = null, action: ActionToast['action'] = null): ActionToast => ({ tone, title, description, action, cancel: null })

export function adoptToastOf(repo: string, result: AdoptResult, openUrl: (url: string) => void): ActionToast {
  switch (result.kind) {
    case 'proposed':
      return toast('success', `Opened PR#${String(result.number)}. Merge it to adopt ${repo}.`, createdLine(result.created), { label: 'Open PR', onClick: () => openUrl(result.url) })
    case 'already-proposed':
      return toast('info', `PR#${String(result.number)} already adopts ${repo}.`, createdLine(result.created), { label: 'Open PR', onClick: () => openUrl(result.url) })
    case 'refused':
      return toast('error', `Couldn't adopt ${repo}`, result.reason)
    case 'failed': {
      const created = result.step === 'labels' ? null : createdLine(result.created)
      const kept = created === null ? '' : `${created.replace(/\.$/, '')}, which stay. `
      return toast('error', 'Adoption stopped before it finished', `${kept}${result.message}`)
    }
  }
}
