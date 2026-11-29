// Every string only the Board page renders. A union's copy is an exhaustive record or switch, so a new variant is a compile error rather than a blank row.
import type { RepositoryState } from '@/types/state'
import type { RepoProblem } from '@/utils/repos'
import type { BoardView } from '@/types/router'
import { defaultNameOf } from '@/utils/labels/display'

export const BOARD_TITLE = 'Board'
export const ALL_REPOSITORIES = 'All repositories'
export const BOARD_LAYOUT_LABEL = 'Board layout'
export const BOARD_UNREACHABLE = "Couldn't reach the main process to read the board. Restart port to try again."
export const NO_REPOSITORIES_EMPTY = 'Add a repository to see its pipeline.'
export const OPEN_REPOSITORIES_LABEL = 'Open Repositories'
export const SHOW_ALL_REPOSITORIES_LABEL = 'Show all repositories'
export const EMPTY_COLUMN_LABEL = 'No tickets'
export const CLOSE_DETAILS_LABEL = 'Close details'
export const PAST_SESSIONS_UNREADABLE = "Couldn't load past sessions. Live sessions still show."
export const WRITE_HISTORY_LABEL = 'History of writes'
export const YOUR_SESSIONS_LABEL = 'Your sessions'

export function nothingAssignedEmpty(scoped: boolean): string {
  return scoped ? "Nothing assigned to you in this repository's pipeline." : 'Nothing assigned to you in the pipeline.'
}

export const UNGATED_BANNER_NOTE = `These are not tracked by port and have no "${defaultNameOf('port')}" label, so CI can't tell them from a human pull request and the merge gate is inactive.`

export function ungatedBannerHeading(count: number): string {
  return `Ungated pull requests · ${String(count)}`
}

/** The accessible name of a swimlane's collapse toggle. */
export function laneToggleAria(name: string, collapsed: boolean): string {
  return `${collapsed ? 'Expand' : 'Collapse'} ${name}`
}

export function boardViewLabel(view: BoardView): string {
  return view === 'board' ? 'Board' : 'List'
}

// --- Repository problems ------------------------------------------------------

export function repoProblemCopy(problem: RepoProblem): string {
  switch (problem.kind) {
    case 'directory-missing':
      return "That folder is gone. It may have moved, or be on a drive that isn't mounted."
    case 'not-a-git-repository':
      return "Not a git repository. Pick the repository's root folder."
    case 'not-port-managed':
      return problem.carriedBy.length > 0
        ? `Not port-managed on ${problem.ref}. ${problem.carriedBy.join(', ')} carry the harness — merge one into the default branch, then rescan.`
        : "Not port-managed. There's no .claude/port.config.json on any branch here."
    case 'config-ref-unreadable':
      return `Can't read the default branch at origin/HEAD — ${problem.message}.`
    case 'config-malformed':
      return `.claude/port.config.json isn't valid JSON — ${problem.message}.`
    case 'config-invalid':
      return `.claude/port.config.json has no usable repo: ${problem.violations[0]?.message ?? 'invalid'}.`
    case 'config-unreadable':
      return `Can't read .claude/port.config.json — ${problem.message}.`
    case 'effective-config-unreadable':
      return `Can't read ${problem.file} — ${problem.message}.`
  }
}

export function notReadyCopy(state: Extract<RepositoryState, { readonly ok: false }>): string {
  if (state.reason === 'not-ready') return repoProblemCopy(state.problem)
  return `Couldn't reach GitHub: ${state.message}. Retrying automatically.`
}

// --- Blocked tickets ----------------------------------------------------------

export const BLOCKED_SECTION_HEADING = 'Blocked on'
export const BLOCKED_AGENT_SAYS = 'The agent says:'
export const BLOCKED_FROM_TICKET = 'From the ticket:'
export const BLOCKED_OPEN_COMMENT = 'Open comment'
export const BLOCKER_ANSWER_LABEL = 'Your answer'
export const BLOCKER_SEND_LABEL = 'Send to agent'

export function blockerSentToast(number: number | null): string {
  return `Sent your answer to ${number !== null ? `#${String(number)}'s` : 'the'} agent. It clears "Blocked" itself and carries on.`
}

export function blockerSendError(error: 'unknown-session' | 'blocked-command' | 'unreachable', number: number | null): string {
  if (error === 'unreachable') return "Couldn't reach the main process. Nothing was sent."
  if (error === 'blocked-command') return "That text is a command the session can't run here. Reword your answer."
  return `That session has ended. Unblock ${number !== null ? `#${String(number)}` : 'the item'} from its row once the board catches up.`
}
