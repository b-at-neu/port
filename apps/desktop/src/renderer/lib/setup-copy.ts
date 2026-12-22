// Every string the Set up port checklist renders — pure, no DOM.
import type { ChecklistStepId } from '@/renderer/lib/setup-model'
import type { SetupAction } from '@/types/setup'

export const SETUP_TITLE = 'Set up port'
export const SETUP_STANDARDS_LINE = 'Engineering standards can be generated from the repository page once setup is done.'
export const SETUP_INTRO = 'port runs Claude Code and gh as pipeline agents. Finish these steps to start.'
export const SETUP_SECTION_TITLE = 'Set Up port'
export const STEP_LABEL: Readonly<Record<ChecklistStepId, string>> = {
  'claude-install': 'Install Claude Code',
  'claude-sign-in': 'Sign in to Claude Code',
  'gh-install': 'Install gh',
  'github-sign-in': 'Sign in to GitHub',
  'gh-stack': 'Install gh-stack',
  repo: 'Add a repository',
}
export const INSTALL_GUIDE_LABEL = 'Install guide'
export const INSTALL_GUIDE_URL: Readonly<Record<'claude-install' | 'gh-install', string>> = {
  'claude-install': 'https://docs.claude.com/en/docs/claude-code/setup',
  'gh-install': 'https://cli.github.com',
}
export const STEP_DONE_LABEL = 'Done'

export function blockedLabel(blockedBy: readonly number[]): string {
  const first = blockedBy[0]
  const last = blockedBy[blockedBy.length - 1]
  return blockedBy.length === 1 ? `Needs step ${String(first)}` : `Needs steps ${String(first)} to ${String(last)}`
}
export const SETUP_UNREACHABLE = "Couldn't reach the main process to check setup. Restart port to try again."
export const PROBE_UNREACHABLE = "Couldn't reach the main process to test the connection."
export const OPEN_BOARD = 'Open board'
export const SKIP_FOR_NOW = 'Skip for now'
export const FINISH_STEPS_FIRST = 'Finish the steps above first.'

export const PENDING_LABEL: Record<SetupAction['kind'], string> = {
  test: 'Testing…',
  'check-again': 'Checking…',
  'add-repository': 'Adding…',
  'sign-in': 'Signing in…',
  'sign-out': 'Signing out…',
}

export const CHECK_AGAIN = 'Check again'
export const TEST_SIGN_IN = 'Test sign-in'
export const ADD_REPOSITORY = 'Add repository'

export const COULDNT_CHECK = "Couldn't check"
export const FOUND = 'Found'
export const DONE = 'Done'
export const NEEDS_YOU = 'Needs you'

export const NOT_VERIFIED_YET = 'Not verified yet.'
export const GH_MISSING = "gh isn't installed. Install it from cli.github.com, then check again."
export const GH_INSTALLED = 'gh is installed.'
export const GH_UNKNOWN = "Couldn't check gh."
export const GH_STACK_INSTALLED = 'The gh-stack extension is installed.'

// GitHub device-flow sign-in copy
export const SIGN_IN_TO_GITHUB = 'Sign in to GitHub'
export const ENTER_CODE_AT = 'Enter this code at github.com/login/device'
export const OPEN_GITHUB = 'Open GitHub'
export const COPY_CODE = 'Copy code'
export const WAITING_FOR_AUTH = 'Waiting for authorization…'
export const GITHUB_SIGNED_IN = 'Signed in to GitHub'
export const SIGN_OUT = 'Sign out'
export const SIGN_OUT_CONFIRM_TITLE = 'Sign out of GitHub?'
export const SIGN_OUT_CONFIRM_BODY = 'Signing out removes the stored tokens. You\'ll need to sign in again.'
export const SIGN_IN_FAILED = "Sign-in didn't finish. Try again."
export const TRY_AGAIN = 'Try again'
export const CANCEL = 'Cancel'
export const GITHUB_UNAVAILABLE = "port can't securely store a GitHub sign-in on this system."
export const GH_STACK_MISSING_PREFIX = "The gh-stack extension isn't installed. Run "
export const GH_STACK_INSTALL_COMMAND = 'gh extension install github/gh-stack'
export const GH_STACK_MISSING_SUFFIX = ', then check again.'
export const GH_STACK_UNKNOWN = "Couldn't check gh's extensions."
export const PICK_FOLDER = 'Pick a folder that holds a port-managed repository.'

export function verifiedBody(elapsedMs: number): string {
  return `Signed in · verified in ${(elapsedMs / 1000).toFixed(1)}s`
}

export function foundBody(version: string | null, path: string | null): string {
  if (version === null) return NOT_VERIFIED_YET
  return `Claude Code ${version}${path !== null ? ` · ${path}` : ''}. ${NOT_VERIFIED_YET}`
}

export function repoSummaryText(label: string, rest: number): string {
  return rest > 0 ? `${label} and ${String(rest)} more` : `${label} added`
}
