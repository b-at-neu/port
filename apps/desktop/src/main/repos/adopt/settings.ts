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
function resolveRules(rules: readonly string[], form: AdoptForm): string[] {
  return rules
    .filter((rule) => (form.production !== null || !rule.includes('{{production}}')) && (form.packageManager !== null || !rule.includes('{{packageManager}}')))
    .map((rule) => fill(rule, { integration: form.integration, production: form.production ?? '', packageManager: form.packageManager ?? '' }))
}

const union = (existing: readonly string[], port: readonly string[]): string[] => [...new Set([...existing, ...port])]

/** Adds port's permission rules to the repository's settings, keeping its own rules and every other key. */
export function buildSettings({ existing, form }: { readonly existing: string | null; readonly form: AdoptForm }): SettingsBuild {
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
  const allow = permissions.allow ?? []
  if (!isStringList(allow)) return notAList('permissions.allow')
  const deny = permissions.deny ?? []
  if (!isStringList(deny)) return notAList('permissions.deny')

  const portAllow = [...resolveRules(permissionsBase.allow, form), TRACKER_ALLOW]
  const portDeny = resolveRules(permissionsBase.deny, form)
  const mergedAllow = union(allow, portAllow)
  const mergedDeny = union(deny, portDeny)
  const kept = new Set(allow).size + new Set(deny).size
  const added = mergedAllow.length + mergedDeny.length - kept

  if (existing !== null && added === 0) {
    return { ok: true, path: SETTINGS_PATH, content: existing, change: 'none', summary: `\`${SETTINGS_PATH}\` already has every port permission rule`, added, kept }
  }
  const content = `${JSON.stringify({ ...root, permissions: { ...permissions, allow: mergedAllow, deny: mergedDeny } }, null, 2)}\n`
  const change = changeOf(existing, content)
  const summary =
    existing === null
      ? `Create \`${SETTINGS_PATH}\` with ${added} port permission rules`
      : `Add ${added} port permission rules to \`${SETTINGS_PATH}\` and keep your ${kept}`
  return { ok: true, path: SETTINGS_PATH, content, change, summary, added, kept }
}
