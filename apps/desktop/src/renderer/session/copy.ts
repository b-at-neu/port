// Every string the Session page and its components render.
import type { HostedSessionSnapshot, SessionCapabilities, SessionEnd, SessionEndReason, SessionPhase } from '@/types/hosting'
import type { RenderableStartFailure, StartFailureCopy } from '@/types/session'
import { RUNTIME_COPY } from '@/renderer/lib/runtime-copy'
import { formatClock } from '@/renderer/lib/time'
import { MAX_ATTACHMENTS, MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_TEXT_BYTES, MAX_TOTAL_BYTES } from '@/utils/hosting/attachments'
import { formatCost, formatTokens, type UsageTotals } from '@/utils/hosting/usage'

interface PhaseCopy {
  readonly composerDisabled: boolean
  readonly composerPlaceholder: string
}

const WORKING_PLACEHOLDER = 'Claude is working — this message runs next.'

export const PHASE_COPY: Readonly<Record<SessionPhase, PhaseCopy>> = {
  starting: { composerDisabled: false, composerPlaceholder: 'Message Claude…' },
  ready: { composerDisabled: false, composerPlaceholder: 'Message Claude…' },
  streaming: { composerDisabled: false, composerPlaceholder: WORKING_PLACEHOLDER },
  interrupting: { composerDisabled: false, composerPlaceholder: WORKING_PLACEHOLDER },
  closing: { composerDisabled: true, composerPlaceholder: '' },
  ended: { composerDisabled: true, composerPlaceholder: 'This session has ended.' },
}

export const SEND_LABEL = 'Send'
export const QUEUE_LABEL = 'Queue'
export const STOP_LABEL = 'Stop'
export const STOPPING_LABEL = 'Stopping…'

interface EndCopy {
  readonly title: string
  readonly body: string
}

export const END_COPY: Readonly<Record<SessionEndReason, EndCopy>> = {
  completed: { title: 'Ended', body: 'Claude Code ended the session.' },
  closed: { title: 'Closed', body: 'You closed this session. Its transcript is under Repositories → Transcripts.' },
  'exit-nonzero': { title: 'Crashed', body: 'Claude Code exited with code {exitCode}.' },
  signal: { title: 'Crashed', body: 'Claude Code was stopped by signal {signal}.' },
  'process-error': { title: 'Crashed', body: 'Claude Code failed to run.' },
  'stream-error': { title: 'Ended unexpectedly', body: "The session ended with an error Port doesn't recognise." },
  'resume-rejected': { title: 'Resume refused', body: 'Claude Code refused to resume at that point.' },
}

export function endBody(end: SessionEnd): string {
  const template = END_COPY[end.reason].body
  return template.replace('{exitCode}', String(end.exitCode)).replace('{signal}', String(end.signal))
}

export function startFailureCopy(result: RenderableStartFailure): StartFailureCopy {
  if (result.kind === 'at-capacity') {
    return { title: 'Port is busy', body: `Port is already hosting ${String(result.limit)} sessions — the limit. Close one or raise the limit in Settings → Pipeline.`, detail: null }
  }
  if (result.kind === 'folder-busy') {
    return { title: 'Folder in use', body: 'Another session is already working in this folder. Start it in a new worktree.', detail: null }
  }
  if (result.kind === 'folder-missing') {
    return result.path !== null
      ? { title: 'Folder missing', body: 'That folder no longer exists. Choose another.', detail: result.path }
      : { title: 'Folder missing', body: "Port couldn't find this session's folder.", detail: null }
  }
  if (result.kind === 'not-git') {
    return { title: 'Not a git repository', body: "This folder isn't a git repository.", detail: null }
  }
  if (result.kind === 'worktree-failed') {
    return { title: "Couldn't create the worktree", body: `Couldn't create the worktree: ${result.message}.`, detail: null }
  }
  if (result.kind === 'repo-unavailable') {
    return { title: 'Repository not ready', body: repoUnavailableToast(result.reason), detail: null }
  }
  const copy = RUNTIME_COPY[result.diagnosis]
  return { title: copy.title, body: copy.body, detail: result.detail }
}

export function repoUnavailableToast(reason: string): string {
  return `This repository isn't ready — ${reason}`
}

export function interruptNote(queuedAfterInterrupt: number | null): string | null {
  if (queuedAfterInterrupt === null) return "Stopped. Port couldn't confirm whether queued messages were cancelled."
  if (queuedAfterInterrupt === 0) return null
  return `Stopped. ${String(queuedAfterInterrupt)} queued message${queuedAfterInterrupt === 1 ? '' : 's'} will still run.`
}

export const EMPTY_TITLE = 'No session open.'
export const RECONNECTING = 'Reconnecting to your session…'
export const SESSIONS_UNREACHABLE = "Couldn't load your sessions from the main process."
export const SEND_FAILED_UNKNOWN_SESSION = 'Port no longer has this session. It may have ended when the app restarted.'
export const SEND_FAILED_UNREACHABLE = "Couldn't reach the main process. Your message wasn't sent."
export const START_UNREACHABLE = "Couldn't reach the main process."
export const EDIT_FOLDER_BUSY_SELF = "Close this session first. Two sessions can't work in one folder."
export const EDIT_PROMPT_MISSING = "This prompt is no longer in the session's recent history, so port can't fork from it."
export const EDIT_NOT_READY = 'This session is still starting. Try again in a moment.'
export const EDIT_UNKNOWN_SESSION = 'This session has ended and was removed. Open it from History.'
export const EDIT_SEND_FAILED = "The new session started, but the prompt wasn't sent. It's in the composer."
export const WINDOW_NOTE = "Earlier messages aren't shown here. The full conversation is in this session's transcript under Repositories → Transcripts."

export const NEW_SESSION_BUTTON = 'New session'
export const CLOSE_BUTTON = 'Close session'
export const CLOSING_BUTTON = 'Closing…'
export const NEEDS_YOU_PILL = 'Needs you'

export function originDividerLabel(origin: HostedSessionSnapshot['origin']): string {
  return origin.kind === 'forked' ? 'Forked here' : 'Resumed here'
}

export const LOADING_COMMANDS = 'Loading commands…'
export const COMMANDS_UNAVAILABLE = 'Commands unavailable in this session'
export const NO_MATCHING_COMMANDS = 'No matching commands'

export const LOADING_FILES = 'Loading files…'
export const FILES_UNREADABLE = "Couldn't list files in this session's folder."
export const NO_MATCHING_FILES = 'No matching files'

export function filesTruncatedNote(limit: number): string {
  return `Showing the first ${limit.toLocaleString('en-US')} files`
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(0)} KB`
}

export function unsupportedFileNotice(name: string): string {
  return `${name} isn't supported. Attach an image (PNG, JPEG, GIF, WebP), a PDF, or a text file.`
}

export function oversizedImageNotice(name: string): string {
  return `${name} is over ${megabytes(MAX_IMAGE_BYTES)}.`
}

export function oversizedPdfNotice(name: string): string {
  return `${name} is over ${megabytes(MAX_PDF_BYTES)}.`
}

export function oversizedTextNotice(name: string): string {
  return `${name} is over ${kilobytes(MAX_TEXT_BYTES)}.`
}

export function unreadableFileNotice(name: string): string {
  return `Couldn't read ${name}.`
}

export const TOO_MANY_ATTACHMENTS_NOTICE = `Only ${String(MAX_ATTACHMENTS)} attachments fit in one message.`
export const TOTAL_TOO_LARGE_NOTICE = `Attachments are over ${megabytes(MAX_TOTAL_BYTES)} in total.`

export const ATTACH_FILES_TOOLTIP = 'Attach files'
export const DROP_TO_ATTACH_HINT = 'Drop to attach'

export function removeAttachmentLabel(name: string): string {
  return `Remove ${name}`
}

export const PIPELINE_SEND_BLOCKED = "The terminal pipeline runs in a terminal session, not in port. port runs this repository's pipeline itself."
export const STAGE_COMMAND_BLOCKED = "port commands don't run inside a stage session. Start them from a new session."

export const QUESTION_HEADING = 'Claude is asking'
export const QUESTION_SEND = 'Send answers'
export const QUESTION_SKIP = 'Skip question'
export const QUESTION_SKIPPED_MESSAGE = 'The operator skipped this question.'
export const QUESTION_OTHER_LABEL = 'Other'

export function questionProgress(total: number): string {
  return total <= 1 ? QUESTION_HEADING : `${QUESTION_HEADING} — 1 of ${String(total)}`
}

export function questionAnswerFailed(kind: string): string {
  return `Couldn't send your answers: ${kind}.`
}

export const PLAN_HEADING = "Claude's plan"
export const PLAN_EMPTY = "Claude didn't include a plan text."
export const PLAN_FEEDBACK_PLACEHOLDER = 'What should Claude change?'
export const PLAN_APPROVE_ACCEPT_EDITS = 'Approve and accept edits'
export const PLAN_APPROVE_ASK = 'Approve, ask before edits'
export const PLAN_KEEP_PLANNING = 'Keep planning'
export const PLAN_SENDING = 'Sending…'

export function planAnswerFailed(kind: string): string {
  return `Couldn't send your decision: ${kind}.`
}

export const PROPOSAL_HEADING = 'Tickets to create'
export const PROPOSAL_NEW_TICKETS = 'New tickets'
export const PROPOSAL_EXISTING_TICKETS = 'Existing tickets'
export const PROPOSAL_EPIC_TAG = 'Epic'
export const PROPOSAL_SHOW_BODY = 'Show body'
export const PROPOSAL_HIDE_BODY = 'Hide body'
export const PROPOSAL_FEEDBACK_PLACEHOLDER = 'What should change?'
export const PROPOSAL_MAKE_EPIC = 'Make it an epic'
export const PROPOSAL_MAKE_ONE_TICKET = 'Make it one ticket'
export const PROPOSAL_REVISE = 'Revise'
export const PROPOSAL_CREATE = 'Create tickets'
export const PROPOSAL_SENDING = 'Sending…'

export function proposalBlockedBy(refs: readonly string[]): string {
  return `Blocked by: ${refs.join(', ')}`
}

export function proposalExistingLine(action: 'update' | 'adopt' | 'block', key: string): string {
  const verb = action === 'update' ? 'Update' : action === 'adopt' ? 'Adopt' : 'Blocks new work'
  return `${verb} ${key}`
}

/** The error a failed card answer keeps in the renderer: the kind, with a `plan-not-approved` refusal's message after a colon. */
export function cardAnswerError(result: { readonly kind: string; readonly message?: string }): string {
  return result.message === undefined ? result.kind : `${result.kind}:${result.message}`
}

export function cardAnswerFailed(error: string): string {
  const [kind = '', ...rest] = error.split(':')
  if (kind === 'plan-not-approved') return `Couldn't approve the plan: ${rest.join(':')}. The card is still open.`
  return kind === 'unknown-permission' || kind === 'not-a-card' ? 'This card is no longer waiting.' : `Couldn't send your decision: ${kind}.`
}

export const RELEASE_NOTES_LABEL = 'Release notes'
export const RELEASE_NOTES_FEEDBACK_PLACEHOLDER = 'What should change?'
export const RELEASE_NOTES_ASK = 'Ask for changes'
export const RELEASE_NOTES_SENDING = 'Sending…'
export const RELEASE_NOTES_BLANK_TOOLTIP = 'Write some notes first.'

export function releaseNotesHeading(subject: string): string {
  return `Release notes for ${subject}`
}

export function releaseNotesPublish(subject: string): string {
  return `Publish ${subject}`
}

export function releaseNotesConfirmTitle(subject: string): string {
  return `Publish ${subject}?`
}

export function releaseNotesConfirmBody(subject: string): string {
  return `This tags the production branch as ${subject} unless that tag already exists, and publishes a GitHub release with these notes.`
}

export const PROPOSAL_SIZE_FLAG = 'Over the size cap'
export const PROPOSAL_SIZE_FLAG_TIP = 'The cap is 1,000 lines or 40 files.'

export function proposalEstimate(estimate: { readonly files: number; readonly lines: number }): string {
  return `About ${estimate.lines.toLocaleString('en-US')} lines across ${String(estimate.files)} files`
}

export const READING_HEADING = 'Check the reading'
export const READING_PURPOSE = 'Purpose'
export const READING_AFFECTED = 'Who is affected'
export const READING_TOUCHES = 'What it touches'
export const READING_UNCLEAR = 'Still unclear'
export const READING_FEEDBACK_PLACEHOLDER = 'What did Claude get wrong?'
export const READING_CORRECT = 'Correct'
export const READING_APPROVE = 'Looks right'

export const BUILD_HEADING_MAJOR = 'Review the build proposal'
export const BUILD_HEADING_SKIP = 'Skip the build proposal?'
export const BUILD_COMPONENTS = 'Components'
export const BUILD_DATA_FLOW = 'Data flow'
export const BUILD_TRADE_OFFS = 'Trade-offs'
export const BUILD_FEEDBACK_PLACEHOLDER = 'What should change?'
export const BUILD_KEEP_EDITING = 'Keep editing'
export const BUILD_APPROVE_MAJOR = 'Approve build'
export const BUILD_APPROVE_SKIP = 'Skip build step'
export const BUILD_OVERRULE_MAJOR = 'Skip the build step'
export const BUILD_OVERRULE_SKIP = 'Propose a build'

export function buildCall(major: boolean, why: string): string {
  return `Claude's call: ${major ? 'major' : 'not major'}. ${why}`
}

export const MOCKUPS_HEADING = 'Check the mockups'
export const MOCKUPS_FEEDBACK_PLACEHOLDER = 'What should change?'
export const MOCKUPS_KEEP_EDITING = 'Keep editing'
export const MOCKUPS_APPROVE = 'Looks right'
export const MOCKUPS_KEEP_EDITING_TIP = 'Write what should change first'

export const MOCKUPS_THEME_LIGHT = 'Light'
export const MOCKUPS_THEME_DARK = 'Dark'

export function mockupAlt(label: string, theme: 'dark'): string {
  return `${label}, ${theme}`
}

export function mockupsCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'screen' : 'screens'}`
}

export function mockupCovers(refs: readonly string[]): string {
  return `Covers ${refs.join(', ')}`
}

export function mockupOpen(label: string): string {
  return `Open ${label} full screen`
}

export const MOCKUP_PREVIOUS = 'Previous mockup'
export const MOCKUP_NEXT = 'Next mockup'

export function mockupKeyHint(name: string, key: string): string {
  return `${name} (${key})`
}

export function mockupPosition(index: number, total: number): string {
  return `${String(index + 1)} of ${String(total)}`
}

export function proposalMockups(labels: readonly string[]): string {
  return `Mockups: ${labels.join(', ')}`
}

export const COMPOSER_QUESTION_PLACEHOLDER = "Answer Claude's question above."
export const COMPOSER_PLAN_PLACEHOLDER = 'Review the plan above.'
export const COMPOSER_PROPOSAL_PLACEHOLDER = 'Answer the proposal above to continue'

export function modelLoadFailed(message: string): string {
  return `Couldn't read the model list: ${message}`
}

export function modeToast(label: string): string {
  return `Mode: ${label}`
}

const SIDEBAR_DOT_LABELS = {
  question: 'Claude is asking a question',
  plan: 'Plan ready for review',
  documents: 'Documents to review',
  reading: 'Reading to check',
  build: 'Build proposal to review',
  mockups: 'Mockups to check',
  proposal: 'Tickets to approve',
  'release-notes': 'Release notes to approve',
  'plan-review': 'Plan ready for review',
  plugins: 'Plugins to review',
  'plugin-install': 'Plugin to install',
  skill: 'Skill to review',
  'wrap-up': 'Analyze is done',
} as const

export function sidebarDotLabel(interactionKind: keyof typeof SIDEBAR_DOT_LABELS): string {
  return SIDEBAR_DOT_LABELS[interactionKind]
}

export const DOCUMENTS_HEADING = "Review the documents before they're written"
export const DOCUMENTS_FEEDBACK_PLACEHOLDER = 'What should Claude change?'
export const DOCUMENTS_KEEP_EDITING = 'Keep editing'
export const DOCUMENTS_WRITE = 'Write documents'
export const DOCUMENTS_SENDING = 'Sending…'
export const DOCUMENTS_PR_TAB = 'Pull request'
export const DOCUMENTS_TAB_LABELS = { engineering: 'Engineering', design: 'Design' } as const

export function documentsAnswerFailed(kind: string): string {
  return `Couldn't send your decision: ${kind}`
}

export function documentsTierSummary(counts: { readonly observed: number; readonly decided: number; readonly proposed: number }): string {
  return `${String(counts.observed)} observed · ${String(counts.decided)} decided · ${String(counts.proposed)} proposed`
}

export const COMPOSER_DOCUMENTS_PLACEHOLDER = 'Review the documents above, then write them or keep editing.'
export const COMPOSER_CARD_PLACEHOLDER = 'Answer the card above to continue.'

interface CapabilitiesBanner {
  readonly text: string
  readonly detail: string | null
}

export function bannerCopy(capabilities: SessionCapabilities): CapabilitiesBanner | null {
  if (capabilities.kind === 'pending') return null
  if (capabilities.kind === 'unavailable') return { text: "Claude Code didn't return this session's commands.", detail: capabilities.message }
  return null
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7)
}

export const DISMISS_BUTTON = 'Dismiss'

export function restoreBannerLine(count: number): string {
  const verb = count === 1 ? 'was' : 'were'
  return `${String(count)} session${count === 1 ? '' : 's'} ${verb} open when Port last closed.`
}

export const RESTORE_RESUME_ALL = 'Resume all'
export const RESTORE_REVIEW = 'Review'
export const RESTORE_FORGET = 'Forget'
export const RESTORE_RESUME_ONE = 'Resume'

export function restoreUnavailableLine(reason: string): string {
  return `This repository isn't ready — ${reason}`
}

export function restoreOpenedLine(startedAt: string, now: Date): string {
  return `opened ${formatClock(startedAt, now)}`
}

export function restorePartialLine(resumed: number, total: number, limit: number): string {
  return `Resumed ${String(resumed)} of ${String(total)} — the limit is ${String(limit)}. Raise it or close a session to resume the rest.`
}

export const USAGE_HEADING = 'Usage'
export const USAGE_THIS_SESSION = 'This session'
export const USAGE_ALL_SESSIONS = 'All sessions'
export const USAGE_NONE = 'No usage reported yet.'

export function usageValue(totals: UsageTotals): string {
  return `${formatCost(totals.costUsd)} · ${formatTokens(totals.totalTokens)} tokens`
}

export function usageSessionsLine(count: number): string {
  return `${String(count)} session${count === 1 ? '' : 's'} with a reading`
}

type MarkKind = 'pinned' | 'archived'

export function menuItemLabel(kind: MarkKind, on: boolean): string {
  if (kind === 'pinned') return on ? 'Unpin' : 'Pin'
  return on ? 'Unarchive' : 'Archive'
}

export const MENU_DISABLED_HINT = 'Available once the session has started'

export function markPendingToast(kind: MarkKind): string {
  return kind === 'pinned' ? 'Updating the pin…' : 'Updating the archive…'
}

export function markSuccessToast(kind: MarkKind, on: boolean): string {
  if (kind === 'pinned') return on ? 'Pinned.' : 'Unpinned.'
  return on ? "Archived. It's hidden from History." : 'Unarchived.'
}

export const ARCHIVE_CONFIRM_PROMPT = 'Archive while Claude is working? The current turn is abandoned.'
export const ARCHIVE_CONFIRM_ACTION = 'Archive session'

export function markFailureToast(kind: MarkKind): string {
  return `Couldn't ${kind === 'pinned' ? 'pin' : 'archive'} the session: its id isn't valid.`
}

export const SESSION_ACTIONS_LABEL = 'Session actions'
export const RENAME_LABEL = 'Rename'

export const CLOSE_CONFIRM_PROMPT = 'Close while Claude is working? The current turn is abandoned.'
export const CLOSE_CONFIRM_NO = 'Keep working'

export const NEW_SESSION_DIALOG_TITLE = 'New session'
export const NEW_SESSION_EMPTY_LINE = 'Pick a folder to start a session in.'
export const NEW_SESSION_CHOOSE_FOLDER = 'Choose folder…'
export const NEW_SESSION_FOLDERS_FAILED = "Couldn't load your folders."
export const NEW_SESSION_WORKTREE_LABEL = 'Create a new worktree'
export const NEW_SESSION_CANCEL = 'Cancel'
export const NEW_SESSION_START = 'Start session'
export const NEW_SESSION_STARTING = 'Starting…'

export const CLOSE_DIALOG_TITLE = 'Close this session?'
export const CLOSE_DIRTY_BODY = 'The worktree has uncommitted changes.'
export const CLOSE_KEEP = 'Keep worktree'
export const CLOSE_REMOVE = 'Remove worktree'
export const CLOSE_REMOVE_ANYWAY = 'Remove anyway'
export const CLOSE_STAGE_TITLE = 'Close this stage session?'
export const CLOSE_STAGE_NO = 'Keep running'

export function closeBody(path: string, branch: string | null): string {
  return `Its worktree ${path}${branch === null ? '' : ` (${branch})`} can be kept or removed. The transcript stays in History.`
}

export function closeStageBody(number: number): string {
  return `The run for #${String(number)} is marked interrupted and its worktree is kept for the pipeline.`
}

export const CLOSE_PENDING = 'Closing the session…'
export const CLOSE_UNKNOWN_SESSION = "That session isn't running any more."
export const CLOSE_REMOVE_FAILED = "Couldn't remove the worktree. The session is closed and still listed."

export function closeSuccessToast(choice: 'keep' | 'remove' | 'force', stage: boolean): string {
  if (stage) return 'Session closed. The run is marked interrupted.'
  return choice === 'keep' ? 'Session closed.' : 'Session closed and its worktree removed.'
}

export function folderMissingToast(path: string | null): string {
  return path !== null ? `This session's folder is gone: ${path}` : "Port couldn't find this session's folder."
}

export const TASK_STOP_TITLE = 'Stop this background task?'
export function taskStopBody(description: string): string {
  return `"${description}" stops now. Claude is told it was stopped.`
}
export const TASK_KEEP_RUNNING = 'Keep running'
export const TASK_STOP_BUTTON = 'Stop task'
export const TASK_STOP_PENDING = 'Stopping the task…'
export const TASK_STOP_SUCCESS = 'Stopped the task.'
export const TASK_STOP_UNKNOWN = 'That task already finished.'
export function taskStopFailed(message: string): string {
  return `Couldn't stop the task: ${message}`
}
export const TASK_STOP_UNKNOWN_SESSION = 'This session has ended.'
