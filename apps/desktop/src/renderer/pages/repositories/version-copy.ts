// Every string for the version states: the list pill and its help, the held gate, and the upgrade card.
import type { HoldCause } from '@/utils/repo-hold'
import type { CompatibilityState, RepoCompatibility } from '@/utils/repos'

const LEGACY_VERSION = '0.0'

export function versionLabel(state: CompatibilityState): string {
  switch (state) {
    case 'ready':
      return 'Ready'
    case 'upgrade-available':
      return 'Upgrade available'
    case 'upgrade-required':
      return 'Upgrade required'
    case 'update-port':
      return 'Update port'
  }
}

export function isLegacyConfig(compatibility: RepoCompatibility): boolean {
  return compatibility.repoVersion === LEGACY_VERSION
}

export function versionHelp(compatibility: RepoCompatibility): string {
  const { state, repoVersion, appVersion } = compatibility
  switch (state) {
    case 'ready':
      return `Config ${repoVersion}, app ${appVersion}. Up to date.`
    case 'upgrade-available':
      return `Config ${repoVersion}, app ${appVersion}. Runs as it is; features added since ${repoVersion} stay off until you upgrade.`
    case 'upgrade-required':
      return isLegacyConfig(compatibility)
        ? `No config version, so this config predates versioning. Dispatch is held until you upgrade it to ${appVersion}.`
        : `Config ${repoVersion}, app ${appVersion}. Dispatch is held until you upgrade.`
    case 'update-port':
      return `Config ${repoVersion}, app ${appVersion}. This config is newer than port, so dispatch is held. Update port to ${repoVersion} or later.`
  }
}

export const MISSING_VERSION_HELP = 'No version signal for this config. Dispatch is held until you upgrade it.'
export const NOT_ADOPTED_LABEL = 'Not adopted'
export const NOT_ADOPTED_HELP = 'No .claude/port.config.json on any branch here. Open it to adopt.'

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
  if (isLegacyConfig(compatibility)) return { title, body: `This config predates config versions. Dispatch is held until you upgrade it to port ${compatibility.appVersion}. ${SESSIONS_FINISH}`, button }
  return { title, body: `Config ${compatibility.repoVersion}, app ${compatibility.appVersion}. Dispatch is held until you upgrade. ${SESSIONS_FINISH}`, button }
}

export function updatePortBanner(compatibility: RepoCompatibility): string {
  return `This config is newer than port ${compatibility.appVersion}. Update port to ${compatibility.repoVersion} or later to run it.`
}

export const UPDATE_PORT_ACTION = 'Open About'
export const DISPATCH_HELD_LABEL = 'Dispatch held'
export const UPGRADE_RETRY = 'Try again'
export const OPEN_PR_LABEL = 'Open PR'

export function upgradeCardTitle(to: string): string {
  return `Upgrade config to ${to}`
}

export function upgradeCardDescription(from: string, to: string, legacy: boolean): string {
  return legacy ? 'This config has no version.' : `Config ${from} → ${to}.`
}

export function upgradeButtonLabel(to: string): string {
  return `Upgrade to ${to}`
}

export function openPrLine(number: number): string {
  return `PR #${String(number)} already upgrades this repository.`
}

export function openPrTooltip(number: number): string {
  return `Merge or close PR #${String(number)} first`
}
