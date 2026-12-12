// Pure version arithmetic for a repository's config against the running app — no I/O, so the contract is testable as tables.
import type { CompatibilityState, PortVersion } from '@/utils/repos'
import { PORT_VERSION } from '@/main/repos/config/schema'

const LEGACY: PortVersion = '0.0'

/** Every config below this reads as legacy: dev-era versions never shipped, so they take the full migration. */
export const LEGACY_FLOOR: PortVersion = '2.0'

function parts(version: PortVersion): readonly [number, number] {
  const [major, minor] = version.split('.')
  return [Number(major), Number(minor)]
}

/** Negative when `a` is older than `b`, zero when equal, positive when newer. */
export function compareVersions(a: PortVersion, b: PortVersion): number {
  const [aMajor, aMinor] = parts(a)
  const [bMajor, bMinor] = parts(b)
  return aMajor !== bMajor ? aMajor - bMajor : aMinor - bMinor
}

/** Reads `portVersion` from the raw parsed JSON, before the strict parse, so a newer config's unknown fields cannot hide it. Anything untrustworthy reads as legacy `0.0` — a mangled version fails closed toward the hold. */
export function probePortVersion(value: unknown): PortVersion {
  if (typeof value !== 'object' || value === null || !('portVersion' in value)) return LEGACY
  const { portVersion } = value
  if (typeof portVersion !== 'string' || !PORT_VERSION.test(portVersion)) return LEGACY
  return compareVersions(portVersion as PortVersion, LEGACY_FLOOR) < 0 ? LEGACY : (portVersion as PortVersion)
}

/** The leading `major.minor` of the app's semver. Throws on anything else: that is a build defect, not an operator state. */
export function appPortVersion(semver: string): PortVersion {
  const match = /^(\d+)\.(\d+)/.exec(semver)
  if (match === null) throw new Error(`app version '${semver}' has no leading major.minor`)
  return `${match[1]}.${match[2]}` as PortVersion
}

export function classifyCompatibility(repo: PortVersion, app: PortVersion): CompatibilityState {
  const order = compareVersions(repo, app)
  if (order > 0) return 'update-port'
  if (compareVersions(repo, LEGACY_FLOOR) < 0) return 'upgrade-required'
  const [repoMajor] = parts(repo)
  const [appMajor] = parts(app)
  if (repoMajor < appMajor) return 'upgrade-required'
  return order < 0 ? 'upgrade-available' : 'ready'
}
