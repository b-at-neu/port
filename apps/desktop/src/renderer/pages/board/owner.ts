// Copy for the owner and dispatch states that need the operator's attention.
import type { RepoDispatchStatus } from '@/types/dispatch'
import { formatAgoSince } from '@/renderer/lib/time'

/** `null` for `app` and `none` — nothing for the operator to act on. */
export function ownershipBannerFor(status: RepoDispatchStatus, repoName: string): string | null {
  if (status.owner === 'terminal') {
    const since = status.ownedSince === null ? '' : ` (since ${formatAgoSince(status.ownedSince, new Date())})`
    return `Your terminal cockpit runs ${repoName}${since}. This board shows its labels and changes nothing here.`
  }
  if (status.owner !== 'unreadable') return null
  return `${repoName} — .port/cockpit.json can't be read (${status.unreadableMessage ?? 'unknown reason'}). Neither this app nor a terminal cockpit runs this repo until it's fixed or deleted.`
}

/** `null` unless this app runs the repository and its Linear setup check blocks dispatch. */
export function linearSetupBannerFor(status: RepoDispatchStatus, repoName: string): string | null {
  if (status.owner !== 'app') return null
  const { state } = status
  switch (state.kind) {
    case 'linear-setup-failed':
      return `${repoName} — Linear team ${state.team} isn't set up for port, so nothing dispatches. ${state.problems.join(' ')} Fix it in Linear; port checks again within 5 minutes.`
    case 'linear-setup-unavailable':
      return `${repoName} — port couldn't check Linear team ${state.team}'s setup (${state.message}), so nothing dispatches until it can.`
    default:
      return null
  }
}
