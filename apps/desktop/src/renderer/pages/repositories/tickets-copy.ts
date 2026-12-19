// Every string on the repo page's Tickets tab.
import type { ActionOutput } from '@/types/ipc'
import type { ActionToast } from '@/types/toast'

export const TICKETS_INVOKE_ERROR = "Couldn't load the Linear connection. Try again."

export const KEY_HELP = "Create a personal API key in Linear's settings. port checks it, then stores it encrypted on this computer for every Linear repository."
export const KEY_STORED_BODY = 'Encrypted on this computer. Every Linear repository uses it.'
export const KEY_FROM_ENV_BODY = 'port is using the LINEAR_API_KEY environment variable. Save a key here to store it encrypted instead.'
export const KEY_INPUT_LABEL = 'Linear API key'
export const KEY_PLACEHOLDER = 'lin_api_…'
export const KEY_UNSTORABLE_TOOLTIP = "This system can't store the key encrypted."
export const SAVE_KEY = 'Save key'
export const SAVING_KEY = 'Checking…'
export const REPLACE_KEY = 'Replace key'
export const REMOVE_KEY = 'Remove key'
export const REMOVE_KEY_TITLE = 'Remove the Linear API key?'
export const REMOVE_KEY_DESCRIPTION = 'Every Linear repository stops dispatching until a key is added again.'
export const KEY_REMOVED = 'Removed the Linear API key.'
export const REMOVING_KEY = 'Removing the Linear key…'

export const savedToast = (name: string, organization: string): string => `Connected to Linear as ${name} (${organization}).`

export const CHOOSE_TEAM = 'Choose a team'
export const TEAM_LABEL = 'Linear team'
export const NO_TEAMS = "This API key can't see any Linear teams."
export const TEAMS_TRUNCATED = 'Showing the first 100 teams.'
export const TRY_AGAIN = 'Try again'
export const teamItem = (key: string, name: string): string => `${key} · ${name}`

export const CHECK_AGAIN = 'Check again'
export const SETUP_UNAVAILABLE_PILL = "Couldn't check"
export const problemsPill = (count: number): string => `${String(count)} ${count === 1 ? 'problem' : 'problems'}`
export const checkedAgo = (ago: string): string => `Checked ${ago}`
export const FIX_IN_LINEAR = 'Fix the others in Linear. port never renames, retypes or moves a state or label.'
export const createMissingLabel = (count: number): string => `Create missing (${String(count)})`
export const CREATING = 'Creating in Linear…'
export const CREATE_CONFIRM = 'Create in Linear'

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`
}

export function createTitle(states: number, labels: number, team: string): string {
  const parts = [states > 0 ? plural(states, 'state') : null, labels > 0 ? plural(labels, 'label') : null].filter((part) => part !== null)
  return `Create ${parts.join(' and ')} on team ${team}?`
}

export const createDescription = (names: readonly string[], team: string): string => `port adds ${names.join(', ')} to team ${team}, states in the Started group. It never changes ones that already exist.`

export const SAVED_IN_KEYRING = 'Saved in keyring'
export const REPLACE = 'Replace'

export function missingSummary(states: number, labels: number): string {
  const parts = [states > 0 ? plural(states, 'workflow state') : null, labels > 0 ? plural(labels, 'label') : null].filter((part) => part !== null)
  return `${parts.join(' and ')} missing. Confirming creates ${states + labels === 1 ? 'it' : 'them'}.`
}

export const createdToast = (names: readonly string[], team: string): string => `Created ${names.join(', ')} on team ${team}.`

export const AUTOMATIONS_TITLE = 'Pull request automations'
export const AUTOMATIONS_ADVICE =
  "Linear's GitHub integration can move tickets when a PR is opened or a review is requested. Those moves fight port's own state changes, so turn them off in Linear's team settings. Keep the one that moves a ticket to Done when its PR merges."

export const PASS_CHECK_FIRST = 'Pass the setup check first.'
export const OPEN_CONFIG_PR = 'Open config PR'
export const connectTitle = (repo: string, team: string): string => `Switch ${repo} to Linear team ${team}?`
export const connectDescription = (integration: string, team: string): string =>
  `port opens a PR into ${integration} that sets tracker to linear and ticketPrefix to ${team}. New tickets come from Linear once it's merged and on the default branch. Tickets already in the pipeline stay GitHub issues, so finish them first.`
export const CONNECT_CONFIRM = 'Open PR'
export const OPENING_PR = 'Opening the config PR…'

export const SECTION_TITLES = { key: 'Linear API key', team: 'Team', setup: 'Setup check' } as const

export const trackerLabel = (tracker: 'github' | 'linear' | undefined, team: string): string => (tracker === 'linear' ? `Linear team ${team}` : 'GitHub issues')
export const SWITCH_TO_LINEAR_HELPER = 'Take tickets from a Linear team instead of GitHub issues.'
export const SWITCH_TO_LINEAR = 'Switch to Linear…'
export const switchDialogTitle = (repo: string): string => `Switch ${repo} to Linear`
export const ADD_KEY_TITLE = 'Add the Linear API key'
export const CLOSE = 'Close'

function toast(tone: ActionToast['tone'], title: string, action: ActionToast['action'] = null): ActionToast {
  return { tone, title, description: null, action, cancel: null }
}

export function connectToastOf(repo: string, team: string, result: ActionOutput<'linear.connect'>, openUrl: (url: string) => void): ActionToast {
  const openPr = (url: string) => ({ label: 'Open PR', onClick: () => openUrl(url) })
  switch (result.kind) {
    case 'proposed':
      return toast('success', `Opened PR#${String(result.number)}. Merge it to switch ${repo} to Linear.`, openPr(result.url))
    case 'already-proposed':
      return toast('info', `PR#${String(result.number)} already makes this change.`, openPr(result.url))
    case 'already-connected':
      return toast('info', `${result.integration} already names Linear team ${team}. port switches once the default branch has it.`)
    case 'failed':
      return toast('error', `Couldn't open the config PR: ${result.message}`)
  }
}
