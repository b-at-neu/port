import { TRACKER_ALLOW, permissionsBase } from '@/main/repos/adopt/assets'
import { changeOf, fill } from '@/main/repos/adopt/file'
import type { SettingsBuild } from '@/types/adoption'
import type { AdoptForm } from '@/utils/adoption'
import { isRecord } from '@/utils/guards'

export const SETTINGS_PATH = '.claude/settings.json'

const refuse = (reason: string): SettingsBuild => ({ ok: false, path: SETTINGS_PATH, reason })

const notAList = (key: string): SettingsBuild => refuse(`\`${SETTINGS_PATH}\` has a \`${key}\` that isn't a list of strings, so port won't merge into it.`)

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** An entry naming a placeholder whose value the repository does not have is dropped, never left unsubstituted. */
function resolveRules(rules: readonly string[], form: SettingsForm): string[] {
  return rules
    .filter((rule) => (form.production !== null || !rule.includes('{{production}}')) && (form.packageManager !== null || !rule.includes('{{packageManager}}')))
    .map((rule) => fill(rule, { integration: form.integration, production: form.production ?? '', packageManager: form.packageManager ?? '' }))
}

const union = (existing: readonly string[], port: readonly string[]): string[] => [...new Set([...existing, ...port])]

type SettingsForm = Pick<AdoptForm, 'integration' | 'production' | 'packageManager'>

function summaryOf(params: { readonly existing: string | null; readonly added: number; readonly removed: number; readonly kept: number }): string {
  const { existing, added, removed, kept } = params
  if (existing === null) return `Create \`${SETTINGS_PATH}\` with ${added} port permission rules`
  if (removed === 0) return `Add ${added} port permission rules to \`${SETTINGS_PATH}\` and keep your ${kept}`
  if (added === 0) return `Remove ${removed} retired permission rules from \`${SETTINGS_PATH}\` and keep your ${kept}`
  return `Add ${added} port permission rules to \`${SETTINGS_PATH}\`, remove ${removed} retired ones and keep your ${kept}`
}

/** Adds port's permission rules to the repository's settings, keeping its own rules and every other key; `retired` rules are removed first. */
export function buildSettings({ existing, form, retired = [] }: { readonly existing: string | null; readonly form: SettingsForm; readonly retired?: readonly string[] }): SettingsBuild {
  let root: unknown = {}
  if (existing !== null) {
    try {
      root = JSON.parse(existing)
    } catch {
      root = null
    }
  }
  if (!isRecord(root)) return refuse(`\`${SETTINGS_PATH}\` isn't a valid JSON object, so port won't merge into it. Fix it, then try again.`)

  const permissions = root.permissions ?? {}
  if (!isRecord(permissions)) return notAList('permissions')
  const rawAllow = permissions.allow ?? []
  if (!isStringList(rawAllow)) return notAList('permissions.allow')
  const rawDeny = permissions.deny ?? []
  if (!isStringList(rawDeny)) return notAList('permissions.deny')

  const dropped = new Set(retired)
  const allow = rawAllow.filter((rule) => !dropped.has(rule))
  const deny = rawDeny.filter((rule) => !dropped.has(rule))
  const removed = new Set(rawAllow).size + new Set(rawDeny).size - new Set(allow).size - new Set(deny).size

  const portAllow = [...resolveRules(permissionsBase.allow, form), TRACKER_ALLOW]
  const portDeny = resolveRules(permissionsBase.deny, form)
  const mergedAllow = union(allow, portAllow)
  const mergedDeny = union(deny, portDeny)
  const kept = new Set(allow).size + new Set(deny).size
  const added = mergedAllow.length + mergedDeny.length - kept

  if (existing !== null && added === 0 && removed === 0) {
    return { ok: true, path: SETTINGS_PATH, content: existing, change: 'none', summary: `\`${SETTINGS_PATH}\` already has every port permission rule`, added, removed, kept }
  }
  const content = `${JSON.stringify({ ...root, permissions: { ...permissions, allow: mergedAllow, deny: mergedDeny } }, null, 2)}\n`
  const change = changeOf(existing, content)
  return { ok: true, path: SETTINGS_PATH, content, change, summary: summaryOf({ existing, added, removed, kept }), added, removed, kept }
}
