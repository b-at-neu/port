// Pure version arithmetic for a repository's config against the running app — no I/O, so the contract is testable as tables.
import type { CompatibilityState, MigrationKey, PortVersion } from '@/utils/repos'
import { PORT_VERSION } from '@/main/repos/config/schema'

const LEGACY: PortVersion = '0.0'

/** The two fields of a migration that version arithmetic reads. */
export interface KeyedMigration {
  readonly version: MigrationKey
  readonly kind: 'additive' | 'breaking'
}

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

/** Reads `portVersion` from the raw parsed JSON, before the strict parse, so a newer config's unknown fields cannot hide it. Anything untrustworthy, or below `floor`, reads as legacy `0.0` — a mangled version fails closed toward the hold. */
export function probePortVersion(value: unknown, floor: PortVersion): PortVersion {
  if (typeof value !== 'object' || value === null || !('portVersion' in value)) return LEGACY
  const { portVersion } = value
  if (typeof portVersion !== 'string' || !PORT_VERSION.test(portVersion)) return LEGACY
  return compareVersions(portVersion as PortVersion, floor) < 0 ? LEGACY : (portVersion as PortVersion)
}

/** The leading `major.minor` of the app's semver. Throws on anything else: that is a build defect, not an operator state. */
export function appPortVersion(semver: string): PortVersion {
  const match = /^(\d+)\.(\d+)/.exec(semver)
  if (match === null) throw new Error(`app version '${semver}' has no leading major.minor`)
  return `${match[1]}.${match[2]}` as PortVersion
}

/** The config version this code writes and understands. An unreleased `next` migration is one step past the app: a major for a breaking one, a minor for an additive one. `next` itself is never a version. */
export function codeConfigVersion(appSemver: string, table: readonly KeyedMigration[]): PortVersion {
  const app = appPortVersion(appSemver)
  const unreleased = table.filter((migration) => migration.version === 'next')
  if (unreleased.length === 0) return app
  const [major, minor] = parts(app)
  return unreleased.some((migration) => migration.kind === 'breaking') ? `${major + 1}.0` : `${major}.${minor + 1}`
}

/** Configs below this read as legacy: the version the latest breaking migration resolves to, or `0.0` when none is. */
export function legacyFloor(appSemver: string, table: readonly KeyedMigration[]): PortVersion {
  const code = codeConfigVersion(appSemver, table)
  const breaking = table.filter((migration) => migration.kind === 'breaking')
  if (breaking.some((migration) => migration.version === 'next')) return code
  return breaking.reduce<PortVersion>((floor, migration) => (migration.version !== 'next' && compareVersions(migration.version, floor) > 0 ? migration.version : floor), LEGACY)
}

export function classifyCompatibility(repo: PortVersion, app: PortVersion): CompatibilityState {
  const order = compareVersions(repo, app)
  if (order > 0) return 'update-port'
  if (repo === LEGACY) return 'upgrade-required'
  const [repoMajor] = parts(repo)
  const [appMajor] = parts(app)
  if (repoMajor < appMajor) return 'upgrade-required'
  return order < 0 ? 'upgrade-available' : 'ready'
}
