// Pure plugin decisions: which picks a catalog already carries, and how a pick is declared in `.claude/settings.json`.
import type { PluginPick } from '@/types/analyze'

export interface CatalogPlugin {
  readonly id: string
  readonly description: string
}

/** Catalog entries matching any term in their id or description, case-insensitively, in catalog order. */
export function matchCatalog(catalog: readonly CatalogPlugin[], terms: readonly string[]): readonly CatalogPlugin[] {
  const needles = terms.map((term) => term.toLowerCase())
  return catalog.filter((plugin) => needles.some((needle) => `${plugin.id} ${plugin.description}`.toLowerCase().includes(needle)))
}

export type SettingsPatch = { readonly ok: true; readonly text: string; readonly changed: boolean } | { readonly ok: false; readonly message: string }

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Declares `pick.id` as enabled, and for a web pick its marketplace, leaving every other key alone. `changed` is false when it already was. */
export function withPlugin(settingsText: string | null, pick: PluginPick): SettingsPatch {
  let settings: Record<string, unknown> = {}
  if (settingsText !== null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(settingsText)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, message: 'the file is not a JSON object' }
    settings = parsed as Record<string, unknown>
  }
  const enabled = objectOf(settings['enabledPlugins'])
  const marketplaces = objectOf(settings['extraKnownMarketplaces'])
  const marketplace = pick.id.slice(pick.id.indexOf('@') + 1)
  const needsMarketplace = pick.tier === 'web' && pick.source !== null && !Object.hasOwn(marketplaces, marketplace)
  if (enabled[pick.id] === true && !needsMarketplace) return { ok: true, text: settingsText ?? '', changed: false }
  const next = { ...settings, enabledPlugins: { ...enabled, [pick.id]: true }, ...(needsMarketplace ? { extraKnownMarketplaces: { ...marketplaces, [marketplace]: { source: pick.source } } } : {}) }
  return { ok: true, text: `${JSON.stringify(next, null, 2)}\n`, changed: true }
}
