// The one migration to 2.0: every config below 2.0 reads as legacy. An unstamped (published-plugin era) config also moves off the copied scripts and onto the seven labels; a stamped dev-era one only loses its retired keys.
import { listPaths } from '@/main/repos/adopt/file'
import { buildSettings, SETTINGS_PATH } from '@/main/repos/adopt/settings'
import { APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH, buildApprovalCheck, buildArtifactsWorkflow } from '@/main/repos/adopt/workflows'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { Migration, UpgradeFacts, UpgradeState } from '@/main/repos/config/migrations'
import { PORT_VERSION } from '@/main/repos/config/schema'
import { carriedDisplayInput } from '@/main/repos/upgrade/legacy-labels'
import { RETIRED_COMMAND_KEYS, retirePluginCommands } from '@/main/repos/upgrade/retire-plugin-commands'
import type { FileBuild, SettingsBuild } from '@/types/adoption'
import { isRecord } from '@/utils/guards'
import { resolveDisplayVocabulary, type DisplayVocabulary } from '@/utils/labels/display'

const SETUP_COMMAND_KEYS = ['artifacts'] as const

export const RETIRED_SCRIPTS = ['scripts/port-worktrees.mjs', 'scripts/port-budget.mjs', 'scripts/port-artifacts.mjs'] as const

const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const

interface Work {
  config: Record<string, unknown>
  texts: Record<string, string | null>
  reasons: Record<string, string[]>
}

const rulesOf = (commands: readonly string[]): string[] => commands.flatMap((command) => [`Bash(${command})`, `Bash(${command} *)`])

function note(work: Work, path: string, fragment: string): void {
  work.reasons[path] = [...(work.reasons[path] ?? []), fragment]
}

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** A builder's output goes into the working texts unless it says there is nothing to change. */
function take(work: Work, build: FileBuild | SettingsBuild): string | null {
  if (!build.ok) return build.reason
  if (build.change !== 'none') {
    work.texts[build.path] = build.content
    note(work, build.path, build.summary)
  }
  return null
}

function packageManagerOf(commands: Readonly<Record<string, unknown>>): (typeof PACKAGE_MANAGERS)[number] | null {
  const bootstrap = commands.bootstrap
  const first = Array.isArray(bootstrap) && typeof bootstrap[0] === 'string' ? bootstrap[0].trim().split(/\s+/)[0] : undefined
  return PACKAGE_MANAGERS.find((manager) => manager === first) ?? null
}

function dropAppOnly(work: Work): void {
  if (!('appOnly' in work.config)) return
  delete work.config.appOnly
  note(work, CONFIG_PATH, 'remove `appOnly`; ownership comes from `.port/cockpit.json`')
}

/** Removes `release.postPublishHook` (and an emptied `release`), returning the command it held. */
function dropPostPublishHook(work: Work): string[] {
  const release = work.config.release
  if (!isRecord(release) || !('postPublishHook' in release)) return []
  const { postPublishHook, ...rest } = release
  if (Object.keys(rest).length > 0) work.config.release = rest
  else delete work.config.release
  note(work, CONFIG_PATH, 'remove `release.postPublishHook`')
  return typeof postPublishHook === 'string' ? [postPublishHook] : []
}

function commandValues(config: Readonly<Record<string, unknown>>, keys: readonly string[]): string[] {
  const commands = config.commands
  if (!isRecord(commands)) return []
  return keys.flatMap((key) => (typeof commands[key] === 'string' ? [commands[key]] : []))
}

/** Removes the setup-only commands, which only an unstamped config still carries. */
function dropSetupCommands(work: Work): void {
  const commands = isRecord(work.config.commands) ? { ...work.config.commands } : null
  if (commands === null) return
  const present = SETUP_COMMAND_KEYS.filter((key) => key in commands)
  if (present.length === 0) return
  for (const key of present) delete commands[key]
  work.config.commands = commands
  note(work, CONFIG_PATH, `remove ${listPaths(present.map((key) => `commands.${key}`))}`)
}

function dropRetiredAllow(work: Work, retired: readonly string[]): void {
  const allow = work.config.extraAllow
  if (!isStringList(allow) || !allow.some((rule) => retired.includes(rule))) return
  const kept = allow.filter((rule) => !retired.includes(rule))
  if (kept.length > 0) work.config.extraAllow = kept
  else delete work.config.extraAllow
  note(work, CONFIG_PATH, 'remove the retired `extraAllow` rules')
}

function retireScripts(work: Work): void {
  for (const path of RETIRED_SCRIPTS) {
    if ((work.texts[path] ?? null) === null) continue
    work.texts[path] = null
    note(work, path, path === 'scripts/port-artifacts.mjs' ? "agents use the app's artifact check, and CI downloads the checker" : 'port no longer uses it')
  }
}

function carryLabels(work: Work, facts: UpgradeFacts): DisplayVocabulary {
  const rawLabels = isRecord(work.config.labels) ? work.config.labels : {}
  const rawStates = isRecord(work.config.states) ? work.config.states : {}
  const carried = carriedDisplayInput(rawLabels, rawStates, facts.overrideEntries)
  const next = { ...work.config }
  delete next.labels
  delete next.states
  if (Object.keys(carried.labels).length > 0) next.labels = carried.labels
  if (Object.keys(carried.states).length > 0) next.states = carried.states
  if (JSON.stringify(rawLabels) !== JSON.stringify(carried.labels) || JSON.stringify(rawStates) !== JSON.stringify(carried.states)) {
    work.config = next
    note(work, CONFIG_PATH, 'move label names to the current seven')
  }
  return resolveDisplayVocabulary({ labels: carried.labels, states: carried.states, overrides: carried.overrides, tracker: facts.tracker })
}

/** A stamped config keeps its settings and workflows: only the retired rules come out. */
function dropRetiredSettingsRules(work: Work, retired: readonly string[]): string | null {
  const existing = work.texts[SETTINGS_PATH] ?? null
  if (existing === null || retired.length === 0) return null
  let root: unknown
  try {
    root = JSON.parse(existing)
  } catch {
    root = null
  }
  if (!isRecord(root)) return `\`${SETTINGS_PATH}\` isn't a valid JSON object, so port won't merge into it. Fix it, then try again.`
  if (!isRecord(root.permissions)) return null
  const permissions = { ...root.permissions }
  let removed = 0
  for (const list of ['allow', 'deny'] as const) {
    const rules = permissions[list]
    if (rules === undefined) continue
    if (!isStringList(rules)) return `\`${SETTINGS_PATH}\` has a \`permissions.${list}\` that isn't a list of strings, so port won't merge into it.`
    const kept = rules.filter((rule) => !retired.includes(rule))
    removed += rules.length - kept.length
    permissions[list] = kept
  }
  if (removed === 0) return null
  work.texts[SETTINGS_PATH] = `${JSON.stringify({ ...root, permissions }, null, 2)}\n`
  note(work, SETTINGS_PATH, `Remove ${removed} retired permission rules from \`${SETTINGS_PATH}\``)
  return null
}

function unstampedSetup(work: Work, facts: UpgradeFacts, retired: readonly string[]): string | null {
  dropSetupCommands(work)
  retireScripts(work)
  const vocabulary = carryLabels(work, facts)
  const commands = isRecord(work.config.commands) ? work.config.commands : {}
  const settings = buildSettings({
    existing: work.texts[SETTINGS_PATH] ?? null,
    form: { integration: facts.integration, production: facts.production, packageManager: packageManagerOf(commands) },
    retired,
  })
  const refusals = [
    take(work, settings),
    work.texts[ARTIFACTS_WORKFLOW_PATH] == null
      ? null
      : take(work, buildArtifactsWorkflow({ existing: work.texts[ARTIFACTS_WORKFLOW_PATH], vocabulary, releaseRepo: facts.releaseRepo, appVersion: facts.appVersion })),
    work.texts[APPROVAL_CHECK_PATH] == null || !facts.approvalGate
      ? null
      : take(work, buildApprovalCheck({ existing: work.texts[APPROVAL_CHECK_PATH], integration: facts.integration, vocabulary })),
  ]
  return refusals.find((reason): reason is string => reason !== null) ?? null
}

function apply(state: UpgradeState, facts: UpgradeFacts): ReturnType<Migration['apply']> {
  const stamped = typeof state.config.portVersion === 'string' && PORT_VERSION.test(state.config.portVersion)
  const work: Work = {
    config: { ...state.config },
    texts: { ...state.texts },
    reasons: Object.fromEntries(Object.entries(state.reasons).map(([path, fragments]) => [path, [...fragments]])),
  }

  dropAppOnly(work)
  const hook = dropPostPublishHook(work)
  const removedCommands = [...commandValues(work.config, stamped ? RETIRED_COMMAND_KEYS : [...RETIRED_COMMAND_KEYS, ...SETUP_COMMAND_KEYS]), ...hook]
  const plugin = retirePluginCommands({ config: work.config, texts: work.texts, reasons: work.reasons })
  work.config = { ...plugin.config }
  work.reasons = Object.fromEntries(Object.entries(plugin.reasons).map(([path, fragments]) => [path, [...fragments]]))

  const retired = [...new Set(rulesOf(stamped ? removedCommands : [...removedCommands, ...RETIRED_SCRIPTS.map((path) => `node ${path}`)]))]
  dropRetiredAllow(work, retired)

  const refusal = stamped ? dropRetiredSettingsRules(work, retired) : unstampedSetup(work, facts, retired)
  return refusal === null ? { ok: true, state: work } : { ok: false, reason: refusal }
}

export const legacyMigration: Migration = {
  version: 'next',
  kind: 'breaking',
  summary: 'Move a pre-2.0 config to port 2.0',
  labels: true,
  apply,
}
