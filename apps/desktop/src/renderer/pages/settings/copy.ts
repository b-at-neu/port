// Settings' tab labels and the copy its sections share.
import type { SessionModel, SessionPermissionMode } from '@/types/hosting'
import type { LogView, SettingsSection } from '@/types/router'
import type { ThemePreference } from '@/types/theme'

export const SETTINGS_TITLE = 'Settings'

export const SECTION_LABEL: Readonly<Record<SettingsSection, string>> = {
  general: 'General',
  repositories: 'Repositories',
  connections: 'Connections',
  usage: 'Usage & Storage',
  logs: 'Logs',
}

export const LOG_LABEL: Readonly<Record<LogView, string>> = {
  audit: 'Audit log',
  incidents: 'Incidents',
  denials: 'Denials',
}

export const SETTINGS_GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3'
export const SETTINGS_COLUMN = 'flex max-w-3xl flex-col gap-8 px-4 py-4'

export function cardReadError(subject: string): string {
  return `Couldn't reach the main process to read ${subject}.`
}

export function cardCheckError(subject: string): string {
  return `Couldn't reach the main process to check ${subject}.`
}

export const RECHECK_LABEL = 'Recheck'
export const CHECKING_LABEL = 'Checking…'
export const TESTING_LABEL = 'Testing…'

export const SESSIONS_TITLE = 'Sessions'
export const SESSIONS_SUBJECT = 'session defaults'
export const SESSION_LIMIT_LABEL = 'Session limit'
export const SESSION_LIMIT_SUBJECT = 'the session limit'
export const MODEL_ROW_LABEL = 'Model'
export const MODEL_HELPER = 'Claude Code default uses the model set in your Claude Code configuration.'
export const MODE_ROW_LABEL = 'Permission mode'

export const MODEL_LABEL: Readonly<Record<SessionModel | 'default', string>> = {
  default: 'Claude Code default',
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
}

export const MODE_LABEL: Readonly<Record<SessionPermissionMode, string>> = {
  default: 'Ask before tools',
  acceptEdits: 'Accept edits',
  plan: 'Plan only',
}

export const MODE_HELPER: Readonly<Record<SessionPermissionMode, string>> = {
  default: 'Claude asks before any tool that isn’t already allowed.',
  acceptEdits: 'File edits apply without asking. Other tools still ask.',
  plan: 'Claude reads and plans, and changes nothing.',
}

export const NOTIFICATIONS_TITLE = 'Notifications'
export const NOTIFICATIONS_SUBJECT = 'notification preferences'
export const NOTIFICATION_ROWS = {
  needsYou: 'When something needs you',
  sessions: 'When your own sessions finish or need permission',
} as const
export const NOTIFICATION_HELPER = {
  needsYou: 'Shown only while no port window is focused.',
  sessions: 'Shown only while no port window is focused.',
} as const

export const APPEARANCE_TITLE = 'Appearance'
export const THEME_ROW_LABEL = 'Theme'
export const THEME_HELPER = 'System follows your operating system’s light or dark setting.'
export const THEME_LABEL: Readonly<Record<ThemePreference, string>> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
}

export const UPDATES_TITLE = 'Updates'
export const UPDATES_SUBJECT = 'the app version'
export const VERSION_ROW_LABEL = 'Version'

export const CLAUDE_CODE_TITLE = 'Claude Code'
export const CLAUDE_CODE_SUBJECT = 'Claude Code'
export const GH_SUBJECT = 'gh'

export function checkedAgoLine(ago: string): string {
  return `Checked ${ago}`
}

export const CLI_ROW_LABEL = 'Command line tool'
export const SIGN_IN_ROW_LABEL = 'Sign-in'
export const LOCAL_SESSIONS_LABEL = 'Local sessions'
export const WORKTREES_LABEL = 'Worktrees'
export const NOT_COUNTED = '—'
export function unreadableWorktrees(repos: readonly string[]): string {
  return `Couldn't read ${repos.join(', ')}`
}

export const NOTHING_SET_UP_BANNER = 'Nothing is set up yet. Work through the steps below to start port.'
export const SETUP_INCOMPLETE_BANNER = "Setup isn't finished. Work through the steps below."
export const CLAUDE_NOT_READY_BANNER = 'Claude Code is not ready, so port cannot start sessions.'

export const GITHUB_TITLE = 'GitHub'
export const GH_ROW_LABEL = 'gh'
export const RATE_LIMIT_ROW_LABEL = 'API rate limit'
export const GITHUB_API_NOTE = 'One gh login serves every repository, so one rate-limit reading is shared.'
export const GH_SIGNED_OUT_BANNER = 'gh is signed out. Run gh auth login.'
export const RATE_LIMITED_BANNER = 'GitHub is close to its rate limit, so reads may be late until it resets.'
export function repoReadBanner(repo: string): string {
  return `Reading ${repo} is failing or stale.`
}
export function repoReadsLabel(repo: string): string {
  return `${repo} reads`
}
export const LOCAL_READS_TITLE = 'Local Reads'
export const NO_REPOSITORY_READ = 'No ready repository to read.'

export const SPEND_TITLE = 'Spend'
export const SPEND_SUBJECT = 'usage'
export const SPEND_EMPTY = 'No usage recorded yet. Totals appear after port hosts a session.'
export const SPEND_COLUMNS = ['Repository', 'Today', '7 days', '30 days'] as const
export const OTHER_FOLDERS = 'Other folders'
export const STORAGE_TITLE = 'Storage'
export const STORAGE_SUBJECT = 'storage'
export const RECALCULATE_LABEL = 'Recalculate'
export const CALCULATING_LABEL = 'Calculating…'
export const CLEAN_UP_LABEL = 'Clean up…'
