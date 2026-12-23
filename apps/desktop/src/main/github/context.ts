import type { Tracker } from '@/types/tracker'
import type { ViewerLoginRead } from '@/types/tracker'
import type { Platform } from '@/main/platform'

export type TrackerContext = { readonly tracker: Tracker }

export type GitHubReadContext = Pick<Platform, 'githubHttp' | 'clock'> & {
  /** The operator's signed-in login — sourced from the identity service, never from a live GraphQL read. */
  readonly operatorLogin: () => Promise<ViewerLoginRead>
}

export type GitHubConditionalContext = Pick<Platform, 'githubConditional' | 'clock'>

export type GitHubPublicContext = Pick<Platform, 'githubPublic'>

export type GitHubWriteContext = Pick<Platform, 'ghWrite' | 'git' | 'clock'>

export type LedgerWriteContext = Pick<Platform, 'ghWrite' | 'fs'>

export type GitHubTrackerContext = GitHubReadContext & GitHubConditionalContext & GitHubWriteContext & LedgerWriteContext
