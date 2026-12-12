// The migration table, keyed by the `major.minor` that introduced each migration, or `next` while unreleased. A released breaking one needs a `.0` key.
import { legacyMigration } from '@/main/repos/upgrade/legacy'
import type { MigrationKey, PortVersion } from '@/utils/repos'
import type { OverrideEntry } from '@/utils/pipeline/overrides'
import { compareVersions, type KeyedMigration } from '@/main/repos/config/version'

/** What a migration may read besides the working state: pure values. */
export interface UpgradeFacts {
  readonly integration: string
  readonly production: string | null
  readonly approvalGate: boolean
  readonly tracker: 'github' | 'linear'
  /** `CLAUDE.md` at the integration head. */
  readonly overrideEntries: readonly OverrideEntry[]
  readonly appVersion: string
  readonly releaseRepo: string
}

export interface UpgradeState {
  readonly config: Readonly<Record<string, unknown>>
  /** `null`: absent, or deleted by an earlier step. */
  readonly texts: Readonly<Record<string, string | null>>
  /** Per path, in step order. */
  readonly reasons: Readonly<Record<string, readonly string[]>>
}

export interface Migration {
  readonly version: MigrationKey
  readonly kind: 'additive' | 'breaking'
  readonly summary: string
  /** Confirming runs the legacy label migration. */
  readonly labels: boolean
  readonly apply: (state: UpgradeState, facts: UpgradeFacts) => { readonly ok: true; readonly state: UpgradeState } | { readonly ok: false; readonly reason: string }
}

export const MIGRATIONS: readonly Migration[] = [legacyMigration]

type Keyed = KeyedMigration

/** The migrations a repository at `from` still needs to reach `to`: `from` excluded, `to` included, in table order. `next` sits above every released version, so it is pending for any repository still below `to`, which is the version `next` resolves to. */
export function pendingMigrations<T extends Keyed>(table: readonly T[], from: PortVersion, to: PortVersion): readonly T[] {
  return table.filter((migration) => {
    if (migration.version === 'next') return compareVersions(from, to) < 0
    return compareVersions(migration.version, from) > 0 && compareVersions(migration.version, to) <= 0
  })
}

export interface MigrationViolation {
  readonly version: MigrationKey
  readonly rule: 'above-app' | 'breaking-on-minor' | 'out-of-order' | 'duplicate-next' | 'next-not-last'
}

/** Minor versions may only add; a breaking migration needs a major key. A key above the shipped app version, or out of strict ascending order, is a defect. `next` is allowed at most once per kind, and only after every released key. */
export function migrationTableViolations(table: readonly Keyed[], app: PortVersion): readonly MigrationViolation[] {
  const violations: MigrationViolation[] = []
  table.forEach((migration, index) => {
    const previous = table[index - 1]
    if (migration.version === 'next') {
      if (table.findIndex((other) => other.version === 'next' && other.kind === migration.kind) !== index) violations.push({ version: migration.version, rule: 'duplicate-next' })
      return
    }
    if (compareVersions(migration.version, app) > 0) violations.push({ version: migration.version, rule: 'above-app' })
    if (migration.kind === 'breaking' && !migration.version.endsWith('.0')) violations.push({ version: migration.version, rule: 'breaking-on-minor' })
    if (previous === undefined) return
    if (previous.version === 'next') violations.push({ version: migration.version, rule: 'next-not-last' })
    else if (compareVersions(previous.version, migration.version) >= 0) violations.push({ version: migration.version, rule: 'out-of-order' })
  })
  return violations
}
