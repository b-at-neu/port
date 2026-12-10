// The migration table, keyed by the `major.minor` that introduced each migration. A breaking one needs a `.0` key.
import { legacyMigration } from '@/main/repos/upgrade/legacy'
import { retireAppOnlyMigration } from '@/main/repos/upgrade/retire-app-only'
import { retirePostPublishHookMigration } from '@/main/repos/upgrade/retire-post-publish-hook'
import type { PortVersion } from '@/utils/repos'
import type { OverrideEntry } from '@/utils/pipeline/overrides'
import { compareVersions } from '@/main/repos/config/version'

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
  readonly version: PortVersion
  readonly kind: 'additive' | 'breaking'
  readonly summary: string
  /** Confirming runs the legacy label migration. */
  readonly labels: boolean
  readonly apply: (state: UpgradeState, facts: UpgradeFacts) => { readonly ok: true; readonly state: UpgradeState } | { readonly ok: false; readonly reason: string }
}

export const MIGRATIONS: readonly Migration[] = [legacyMigration, retirePostPublishHookMigration, retireAppOnlyMigration]

type Keyed = Pick<Migration, 'version' | 'kind'>

/** The migrations a repository at `from` still needs to reach `to`: `from` excluded, `to` included, in table order. */
export function pendingMigrations<T extends Keyed>(table: readonly T[], from: PortVersion, to: PortVersion): readonly T[] {
  return table.filter((migration) => compareVersions(migration.version, from) > 0 && compareVersions(migration.version, to) <= 0)
}

export interface MigrationViolation {
  readonly version: PortVersion
  readonly rule: 'above-app' | 'breaking-on-minor' | 'out-of-order'
}

/** Minor versions may only add; a breaking migration needs a major key. A key above the shipped app version, or out of strict ascending order, is a defect. */
export function migrationTableViolations(table: readonly Keyed[], app: PortVersion): readonly MigrationViolation[] {
  const violations: MigrationViolation[] = []
  table.forEach((migration, index) => {
    const previous = table[index - 1]
    if (compareVersions(migration.version, app) > 0) violations.push({ version: migration.version, rule: 'above-app' })
    if (migration.kind === 'breaking' && !migration.version.endsWith('.0')) violations.push({ version: migration.version, rule: 'breaking-on-minor' })
    if (previous !== undefined && compareVersions(previous.version, migration.version) >= 0) violations.push({ version: migration.version, rule: 'out-of-order' })
  })
  return violations
}
