// Every string only the Board page renders. A union's copy is an exhaustive record or switch, so a new variant is a compile error rather than a blank row.
import type { PipelineFailureKind } from '@/types/github'
import type { RepositoryState } from '@/types/state'
import type { RepoProblem } from '@/utils/repos'
import type { BoardView } from '@/types/router'
import type { Gate, Hold } from '@/utils/pipeline/ticket'

export const BOARD_TITLE = 'Board'
export const BOARD_LAYOUT_LABEL = 'Board layout'
export const NO_REPOSITORIES_EMPTY = 'Add a repository to see its pipeline.'
export const NONE_READY_EMPTY = 'None of your repositories is set up for port yet. Adopt one to see its pipeline.'
export const OPEN_REPOSITORIES_LABEL = 'Open Repositories'
export const EMPTY_COLUMN_LABEL = 'No tickets'
export const CLOSE_DETAILS_LABEL = 'Close details'
export const WRITE_HISTORY_LABEL = 'History of writes'
export const WAITING_ON_YOU_LABEL = 'Waiting on you'
export const HELD_LABEL = 'Held'
export const TICK_HOLD_LABEL = 'Waiting'
export const PIPELINE_NOTES_LABEL = 'Pipeline'
export const OVERRIDE_MENU_LABEL = 'Override stage'

/** What the operator must do at a gate, leading with the action. `pr` is the pull request's number when it is known. */
export function waitingOnYouLine(gate: Gate, number: number, pr: number | null): string {
  switch (gate) {
    case 'plan-approval':
      return `Review the plan for #${String(number)}.`
    case 'merge':
      return pr !== null ? `Merge PR#${String(pr)} on GitHub.` : `Merge #${String(number)}'s PR on GitHub.`
    case 'question':
      return "Answer the agent's question in its session."
    case 'permission':
      return "Allow or deny the agent's request in Needs you."
    case 'escalation':
      return `Decide on #${String(number)} in Needs you. The pipeline escalated it to you.`
    case 'interrupted':
      return `Restart #${String(number)} from Needs you. Its session was interrupted.`
  }
}

export const RECORD_HOLD_LINE: Readonly<Record<Hold, string>> = {
  paused: 'Held by you. Resume queues it again.',
  budget: 'Held while the repository is over its budget.',
  capacity: 'Held until a session slot frees up.',
  contention: 'Held until another ticket stops changing the same files.',
  checks: 'Held until its checks finish.',
  mergeability: 'Held until GitHub works out whether it merges cleanly.',
}

export const NOTHING_ASSIGNED_EMPTY = "Nothing assigned to you in this repository's pipeline."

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
  return githubUnavailableBanner(state.kind, state.message).message
}

export const BOARD_TRY_AGAIN_LABEL = 'Try again'

export function githubUnavailableBanner(failure: PipelineFailureKind, message: string): { readonly message: string; readonly retry: boolean } {
  switch (failure) {
    case 'service-unreachable':
      return { message: "port's token service is unreachable, so dispatch is paused. Nothing runs under your own login.", retry: true }
    case 'app-not-installed':
      return { message: "The port GitHub App isn't installed on this repository, so dispatch is paused. Install it under Settings → Repositories.", retry: false }
    case 'unauthenticated':
      return { message: 'Sign in to GitHub under Settings → Connections. port is signed out, so dispatch is paused.', retry: false }
    case 'forbidden':
      return { message: `GitHub refused access, so dispatch is paused. ${message.replace(/\.$/, '')}.`, retry: false }
    default:
      return { message: `Couldn't reach GitHub: ${message}. Retrying automatically.`, retry: false }
  }
}

export function githubReadFailedCopy(failure: PipelineFailureKind, message: string): string {
  switch (failure) {
    case 'unauthenticated':
    case 'forbidden':
      return githubUnavailableBanner(failure, message).message
    case 'app-not-installed':
      return 'The port GitHub App is not installed on this repository.'
    case 'service-unreachable':
      return "port's token service is unreachable. Check your connection, then try again."
    case 'network':
      return "Couldn't reach GitHub. Check your connection, then try again."
    case 'rate-limited':
      return "GitHub's rate limit is used up. Try again once it resets."
    default:
      return `Couldn't reach GitHub: ${message}.`
  }
}

// --- Dispatch anyway ----------------------------------------------------------

export const SHARED_FILES_LABEL = 'Shared files:'

export const DISPATCH_ANYWAY_LABEL = 'Dispatch anyway'

export const NOT_RUNNING_REPO_REASON = "This app isn't running this repository."

export const FORCE_CONFIRM_LABEL = 'Dispatch anyway'

export function forceDispatchTitle(number: number): string {
  return `Dispatch #${String(number)} anyway?`
}

export function forceDispatchLead(number: number, paths: number, blocker: number, blockerStage: string): string {
  return `#${String(number)} shares ${String(paths)} file(s) with #${String(blocker)} (${blockerStage}):`
}

export const FORCE_DISPATCH_WARNING = 'Both will edit these files at once, so whichever merges second will probably need a rebase.'

export function forceDispatchPending(number: number): string {
  return `Dispatching #${String(number)}…`
}

export function forceDispatchedTitle(number: number): string {
  return `#${String(number)} will dispatch on the next tick.`
}

export function notHeldTitle(number: number): string {
  return `#${String(number)} isn't held anymore. Nothing to force.`
}

export function notOwnedTitle(number: number): string {
  return `This app doesn't run that repository, so it can't dispatch #${String(number)}.`
}

// --- Stack on #N --------------------------------------------------------------

export const INTEGRATION_BRANCH_FALLBACK = 'the integration branch'

export function stackApproveLabel(base: number): string {
  return `Stack on #${String(base)}`
}

export function stackApproveTitle(number: number, base: number): string {
  return `Stack #${String(number)} on #${String(base)}?`
}

export function stackApproveLead(number: number, base: number, integration: string): string {
  return `#${String(number)} will be implemented on #${String(base)}'s branch instead of ${integration}, so its pull request stacks on #${String(base)}'s.`
}

export function stackApproveNote(base: number): string {
  return `If #${String(base)}'s pull request closes or another ticket stacks on it first, this ticket goes back to waiting — it never moves to a different base.`
}

export function stackApprovePending(number: number): string {
  return `Approving #${String(number)}…`
}

export function stackApprovedTitle(number: number, base: number): string {
  return `#${String(number)} will stack on #${String(base)} on the next tick.`
}

export function stackNotHeldTitle(number: number, base: number): string {
  return `#${String(number)} isn't waiting to stack on #${String(base)} anymore. Nothing to approve.`
}

export function stackBaseTakenTitle(number: number, base: number): string {
  return `Another ticket is already stacking on #${String(base)}, so #${String(number)} wasn't approved.`
}

export function stackNotOwnedTitle(number: number): string {
  return `This app doesn't run that repository, so it can't stack #${String(number)}.`
}

// --- Blocked tickets ----------------------------------------------------------

export const BLOCKED_SECTION_HEADING = 'Blocked on'
export const BLOCKED_AGENT_SAYS = 'The agent says:'
export const QUESTIONS_AGENT_ASKS = 'The agent asks:'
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
