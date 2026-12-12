// Pure event-to-property mappings for the lifecycle, update and adoption funnel. Every switch is exhaustive, so a new kind fails typecheck instead of falling to `other`.
import type { CommandResult } from '@/types/platform'
import type { GhStatus } from '@/types/gh'
import type { RuntimeDiagnosis } from '@/types/runtime'
import type { ToolVersions, TrackProps } from '@/types/telemetry'
import type { UpdateDownloadErrorKind, UpdateErrorKind } from '@/types/update'
import { compareVersions, parseVersion } from '@/utils/release/version'
import { SEMVER } from '@/utils/telemetry/properties'

export type LaunchEvent =
  | { readonly event: 'first_launch'; readonly props: TrackProps<'first_launch'> }
  | { readonly event: 'app_launched'; readonly props: TrackProps<'app_launched'> }
  | { readonly event: 'update_installed'; readonly props: TrackProps<'update_installed'> }

/** `stored` is the last version seen, `null` when there is none; `unreadable` marks a file that could not be read, so `stored` says nothing. */
export interface LaunchInput {
  readonly stored: string | null
  readonly unreadable: boolean
  readonly current: string
  readonly hasRegistry: boolean
  readonly versions: ToolVersions
}

export function launchEvents({ stored, unreadable, current, hasRegistry, versions }: LaunchInput): readonly LaunchEvent[] {
  const events: LaunchEvent[] = []
  if (stored === null && !unreadable && !hasRegistry) events.push({ event: 'first_launch', props: {} })
  const previous = stored !== null && !unreadable && stored !== current && SEMVER.test(stored) ? stored : null
  events.push({ event: 'app_launched', props: { previous_app_version: previous, ...versions } })
  const from = previous === null ? null : parseVersion(previous)
  const to = parseVersion(current)
  if (from !== null && to !== null && compareVersions(to, from) > 0) events.push({ event: 'update_installed', props: { to_version: current } })
  return events
}

export type PreflightOutcome = Pick<TrackProps<'preflight_finished'>, 'check' | 'passed' | 'reason'>

function failed(check: PreflightOutcome['check'], reason: Exclude<PreflightOutcome['reason'], 'ok'>): PreflightOutcome {
  return { check, passed: false, reason }
}

const passed = (check: PreflightOutcome['check']): PreflightOutcome => ({ check, passed: true, reason: 'ok' })

export function claudePreflight(diagnosis: RuntimeDiagnosis, belowMinimum: boolean): PreflightOutcome {
  switch (diagnosis) {
    case 'verified':
    case 'unverified':
      return belowMinimum ? failed('claude', 'outdated') : passed('claude')
    case 'cli-missing':
    case 'bundled-fallback':
      return failed('claude', 'missing')
    case 'unauthenticated':
    case 'token-stale':
      return failed('claude', 'unauthenticated')
    case 'cli-unusable':
    case 'policy-refused':
    case 'probe-failed':
      return failed('claude', 'error')
  }
}

export function ghPreflight(kind: GhStatus['kind']): PreflightOutcome {
  switch (kind) {
    case 'signed-in':
      return passed('gh')
    case 'signed-out':
      return failed('gh', 'unauthenticated')
    case 'missing':
      return failed('gh', 'missing')
    case 'unknown':
      return failed('gh', 'error')
  }
}

export function gitPreflight(result: CommandResult): PreflightOutcome {
  if (result.ok) return passed('git')
  return failed('git', result.kind === 'not-found' ? 'missing' : 'error')
}

export function checkFailureReason(kind: UpdateErrorKind): TrackProps<'update_failed'>['reason'] {
  switch (kind) {
    case 'offline':
      return 'network'
    case 'rate-limited':
      return 'rate_limited'
    case 'malformed':
      return 'malformed'
    case 'unavailable':
      return 'other'
  }
}

export function downloadFailureReason(kind: UpdateDownloadErrorKind): TrackProps<'update_failed'>['reason'] {
  switch (kind) {
    case 'interrupted':
      return 'network'
    case 'incomplete':
      return 'incomplete'
    case 'unavailable':
      return 'other'
  }
}
