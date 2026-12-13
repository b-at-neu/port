// Every string on the Releases screen.
import type { BumpOutcome, PullLink, ReleaseRunResult, ReleaseStatus, VersionOption } from '@/types/release'

export const RELEASES_TITLE = 'Releases'
export const NO_REPOSITORIES = 'Register a repository to see its releases.'
export const PREVIOUS_RELEASES = 'Previous releases'
export const NO_RELEASES = 'No releases yet.'
export const CUT_RELEASE = 'Cut release'
export const OPEN_RELEASE_PR = 'Open release PR'
export const OPEN_BUMP_PR = 'Open bump PR'
export const OPEN_PR = 'Open PR'
export const OPEN_ON_GITHUB = 'Open on GitHub'
export const WAITING_ON_YOU = 'Waiting on you'
export const NOTES_EMPTY_TOOLTIP = "Notes can't be empty"
export const NOTES_LABEL = 'Release notes'
export const VERSION_PLACEHOLDER = 'Pick a version'
export const CUSTOM_VERSION_LABEL = 'Custom version…'
export const CUSTOM_VERSION_ERROR = 'Use X.Y.Z, optionally with a prerelease like 1.5.0-beta.1.'
export const NOTES_EMPTY = 'No notes were written for this release.'
export const LATEST_TAG = 'Latest'
export const PRERELEASE_TAG = 'Prerelease'
export const OPENED_TOAST = 'Opened the release pull request.'
export const ISSUES_LABEL = 'Tickets included'
export const ISSUES_EMPTY = 'No PRs in this release closed a ticket.'
export const TRY_AGAIN = 'Try again'
export const REFRESH_LABEL = 'Refresh'
export const OPEN_RELEASE_ACTION = 'Open release'

export function issuesHeading(count: number | null): string {
  return count === null ? ISSUES_LABEL : `${ISSUES_LABEL} · ${String(count)}`
}

export function showMoreIssues(hidden: number): string {
  return `Show ${String(hidden)} more`
}

export function issuesFailureCopy(message: string): string {
  return `Couldn't read this release's tickets: ${message}`
}

export function readFailureCopy(repo: string, message: string): string {
  return `Couldn't read releases for ${repo}: ${message}`
}

export function repoListFailureCopy(message: string): string {
  return `Couldn't read the repository list: ${message}`
}

export function currentVersionCopy(version: string | null): string | null {
  return version === null ? null : `Current v${version}`
}

export function mergedSinceCopy(count: number, sinceTag: string | null): string {
  const prs = `${String(count)} ${count === 1 ? 'PR' : 'PRs'} merged`
  return sinceTag === null ? `${prs}, no release yet` : `${prs} since ${sinceTag}`
}

export function noMergedPrsCopy(integration: string, sinceTag: string | null): string {
  return sinceTag === null ? `No PRs merged into ${integration} yet.` : `No PRs merged into ${integration} since ${sinceTag}.`
}

export function versionOptionLabel(option: VersionOption): string {
  return `${option.version} — ${option.kind}`
}

export function cutDialogBody(status: ReleaseStatus): string {
  const production = status.production ?? 'the production branch'
  const release = `the release PR from ${status.integration} into ${production}`
  return status.versionSource === 'package' ? `This opens a bump PR into ${status.integration}, then ${release}.` : `This opens ${release}.`
}

export function bumpedCopy(integration: string, version: string): string {
  return `${integration} already carries v${version}.`
}

export const WAITING_BUMP_COPY = 'Merge the bump PR first, then the release PR.'

export function waitingMergeCopy(release: PullLink, version: string | null): string {
  return version === null ? `Merge PR#${String(release.number)} to ship this release.` : `Merge PR#${String(release.number)} to ship v${version}.`
}

export function readyToPublishCopy(version: string, production: string): string {
  return `v${version} is merged into ${production}. Review the notes, then publish.`
}

export function prePublishBlockedCopy(version: string, production: string, oid: string): string {
  return `v${version} can't be published yet. These checks failed on ${production} at ${oid.slice(0, 7)}:`
}

export function prePublishFixHint(production: string): string {
  return `Merge a fix into ${production}, then refresh.`
}

export const DRAFT_NOTES = 'Draft release notes'
export const DRAFT_NOTES_STARTING = 'Starting…'
export const WRITE_NOTES_HERE = 'Write notes here instead'

export function notesGuideLine(path: string): string {
  return `Notes follow ${path}.`
}

export function draftStartFailed(reason: string): string {
  return `Couldn't start the release notes session: ${reason}`
}

export function draftReusedToast(version: string): string {
  return `A release notes session for v${version} is already open.`
}

export function publishLabel(version: string): string {
  return `Publish v${version}`
}

export function publishDialogTitle(version: string): string {
  return `Publish v${version}?`
}

export function publishDialogBody(version: string, production: string, oid: string, tagged: string | null): string {
  if (tagged !== null) return `v${version} is already tagged at ${oid}. This publishes its GitHub release with these notes.`
  return `This tags ${oid} on ${production} as v${version} and publishes a GitHub release with these notes.`
}

/** What the bump did about a leftover `bump/v<version>`; nothing to say when it was simply created. */
export function bumpOutcomeCopy(outcome: BumpOutcome | null, branch: string, integration: string, version: string): string | null {
  switch (outcome) {
    case 'reused':
      return `Reused ${branch}, which already carries v${version}.`
    case 'recreated':
      return `Recreated ${branch} from ${integration}, because its version files didn't carry v${version}.`
    case 'skipped':
      return `${integration} already carries v${version}, so no bump PR was needed.`
    default:
      return null
  }
}

export const OPENING_PENDING = 'Opening the release PR…'

export function publishingPending(version: string): string {
  return `Publishing v${version}…`
}

export function publishedToast(version: string): string {
  return `Published v${version}.`
}

export function abandonedCopy(release: PullLink, version: string): string {
  return `PR#${String(release.number)} for v${version} was closed without merging. Reopen it on GitHub to continue.`
}

export function conflictCopy(branches: readonly string[]): string {
  return `${branches.length === 2 ? 'Two' : String(branches.length)} bump branches are open: ${branches.join(', ')}. Delete one on GitHub.`
}

const MUTED_LINES = {
  off: 'Releases are off for this repository.',
  'single-branch': 'This repository has one long-lived branch, so there is nothing to release into.',
  misconfigured: 'release.versionFiles is empty, so there is no version to bump. Fix .claude/port.config.json.',
} as const

export function mutedLine(kind: keyof typeof MUTED_LINES): string {
  return MUTED_LINES[kind]
}

const STEP_LABELS = { version: 'run release.versionCommand', bump: 'push the bump commit', 'bump-pr': 'open the bump PR', 'release-pr': 'open the release PR', publish: 'publish the release' } as const

/** The toast for a `refused` or `failed` result; every other result has its own success path. */
export function runProblemCopy(result: Extract<ReleaseRunResult, { kind: 'refused' | 'failed' }>): string {
  if (result.kind === 'refused') return result.message
  const firstLine = result.stderr.trim().split('\n')[0] ?? ''
  return `Couldn't ${STEP_LABELS[result.step]}${firstLine === '' ? '.' : `: ${firstLine}`} What was created stays; run it again to resume.`
}
