// The migration table, keyed by the `major.minor` that introduced each migration. Empty until the first migration ships.
import type { PortVersion } from '@/utils/repos'
import { compareVersions } from '@/main/repos/config/version'

export interface Migration {
  readonly version: PortVersion
  readonly kind: 'additive' | 'breaking'
  readonly summary: string
}

export const MIGRATIONS: readonly Migration[] = []

/** The migrations a repository at `from` still needs to reach `to`: `from` excluded, `to` included, in table order. */
export function pendingMigrations(table: readonly Migration[], from: PortVersion, to: PortVersion): readonly Migration[] {
  return table.filter((migration) => compareVersions(migration.version, from) > 0 && compareVersions(migration.version, to) <= 0)
}

export interface MigrationViolation {
  readonly version: PortVersion
  readonly rule: 'above-app' | 'breaking-on-minor' | 'out-of-order'
}

/** Minor versions may only add; a breaking migration needs a major key. A key above the shipped app version, or out of strict ascending order, is a defect. */
export function migrationTableViolations(table: readonly Migration[], app: PortVersion): readonly MigrationViolation[] {
  const violations: MigrationViolation[] = []
  table.forEach((migration, index) => {
    const previous = table[index - 1]
    if (compareVersions(migration.version, app) > 0) violations.push({ version: migration.version, rule: 'above-app' })
    if (migration.kind === 'breaking' && !migration.version.endsWith('.0')) violations.push({ version: migration.version, rule: 'breaking-on-minor' })
    if (previous !== undefined && compareVersions(previous.version, migration.version) >= 0) violations.push({ version: migration.version, rule: 'out-of-order' })
  })
  return violations
}
