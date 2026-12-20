// Every string for the version states: the held gate and the upgrade section.
import type { HoldCause } from '@/utils/repo-hold'
import type { RepoCompatibility } from '@/utils/repos'

const LEGACY_VERSION = '0.0'

export function isLegacyConfig(compatibility: RepoCompatibility): boolean {
  return compatibility.repoVersion === LEGACY_VERSION
}

const SESSIONS_FINISH = 'Sessions already running finish.'

export interface HeldGateCopy {
  readonly title: string
  readonly body: string
  readonly button: string
}

/** `compatibility` is absent only for a hand-built entry; it reads as an upgrade without versions to name. */
export function heldGateCopy(cause: HoldCause, compatibility: RepoCompatibility | undefined, name: string): HeldGateCopy {
  const title = `${name} is held`
  if (cause === 'update-port') {
    const repoVersion = compatibility?.repoVersion ?? 'the config version'
    const appVersion = compatibility?.appVersion ?? 'this version'
    return { title, body: `Config ${repoVersion} is newer than port ${appVersion}. Dispatch is held until you update port to ${repoVersion} or later. ${SESSIONS_FINISH}`, button: 'Update port' }
  }
  const button = 'Review upgrade'
  if (compatibility === undefined) return { title, body: `Dispatch is held until you upgrade this config. ${SESSIONS_FINISH}`, button }
  if (isLegacyConfig(compatibility)) return { title, body: `This config predates port 2.0. Dispatch is held until you upgrade it to port ${compatibility.appVersion}. ${SESSIONS_FINISH}`, button }
  return { title, body: `Config ${compatibility.repoVersion}, app ${compatibility.appVersion}. Dispatch is held until you upgrade. ${SESSIONS_FINISH}`, button }
}

export const UPGRADE_RETRY = 'Try again'
export const OPEN_PR_LABEL = 'Open PR'

export function upgradeCardTitle(to: string): string {
  return `Upgrade config to ${to}`
}

export function upgradeCardDescription(from: string, to: string, legacy: boolean): string {
  return legacy ? 'This config predates port 2.0.' : `Config ${from} → ${to}.`
}
