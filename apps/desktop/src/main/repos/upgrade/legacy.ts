// The first migration: a repository set up by an old `/port:init` moves to the app's own tooling and the seven labels.
import { TRACKER_ALLOW, TRACKER_COMMAND, TRACKER_SCRIPT_PATH } from '@/main/repos/adopt/assets'
import { listPaths } from '@/main/repos/adopt/file'
import { buildSettings, SETTINGS_PATH } from '@/main/repos/adopt/settings'
import { APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH, buildApprovalCheck, buildArtifactsWorkflow, buildTrackerScript } from '@/main/repos/adopt/workflows'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { Migration, UpgradeFacts, UpgradeState } from '@/main/repos/config/migrations'
import { carriedDisplayInput } from '@/main/repos/upgrade/legacy-labels'
import type { FileBuild, SettingsBuild } from '@/types/adoption'
import { isRecord } from '@/utils/guards'
import { resolveDisplayVocabulary, type DisplayVocabulary } from '@/utils/labels/display'

const RETIRED_COMMANDS = ['worktrees', 'budget', 'artifacts'] as const

export const RETIRED_SCRIPTS = ['scripts/port-worktrees.mjs', 'scripts/port-budget.mjs', 'scripts/port-artifacts.mjs'] as const

const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const

interface Work {
  config: Record<string, unknown>
  texts: Record<string, string | null>
  reasons: Record<string, string[]>
}

/** The permission rules that allowed the removed commands, and the deleted scripts run through `node`. */
export function retiredRules(rawCommands: readonly string[]): string[] {
  const commands = [...rawCommands, ...RETIRED_SCRIPTS.map((path) => `node ${path}`)]
  return [...new Set(commands.flatMap((command) => [`Bash(${command})`, `Bash(${command} *)`]))]
}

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

function setExtraAllow(work: Work, rules: string[], fragment: string): void {
  work.config.extraAllow = rules
  note(work, CONFIG_PATH, fragment)
}

function packageManagerOf(commands: Readonly<Record<string, unknown>>): (typeof PACKAGE_MANAGERS)[number] | null {
  const bootstrap = commands.bootstrap
  const first = Array.isArray(bootstrap) && typeof bootstrap[0] === 'string' ? bootstrap[0].trim().split(/\s+/)[0] : undefined
  return PACKAGE_MANAGERS.find((manager) => manager === first) ?? null
}

/** Removes the three retired commands and returns the values they held. */
function retireCommands(work: Work): string[] {
  const commands = isRecord(work.config.commands) ? { ...work.config.commands } : null
  if (commands === null) return []
  const present = RETIRED_COMMANDS.filter((key) => key in commands)
  const values = present.flatMap((key) => (typeof commands[key] === 'string' ? [commands[key]] : []))
  for (const key of present) delete commands[key]
  if (present.length > 0) {
    work.config.commands = commands
    note(work, CONFIG_PATH, `remove ${listPaths(present.map((key) => `commands.${key}`))}`)
  }
  return values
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

function addTracker(work: Work): void {
  const commands = isRecord(work.config.commands) ? work.config.commands : {}
  const current = commands.tracker
  if (current !== undefined && current !== null && current !== TRACKER_COMMAND) return
  if (current === undefined || current === null) {
    work.config.commands = { ...commands, tracker: TRACKER_COMMAND }
    const allow = work.config.extraAllow ?? []
    if (isStringList(allow) && !allow.includes(TRACKER_ALLOW)) work.config.extraAllow = [...allow, TRACKER_ALLOW]
    note(work, CONFIG_PATH, 'add `commands.tracker`')
  }
  take(work, buildTrackerScript(work.texts[TRACKER_SCRIPT_PATH] ?? null))
}

function apply(state: UpgradeState, facts: UpgradeFacts): ReturnType<Migration['apply']> {
  const work: Work = {
    config: { ...state.config },
    texts: { ...state.texts },
    reasons: Object.fromEntries(Object.entries(state.reasons).map(([path, fragments]) => [path, [...fragments]])),
  }
  const removedValues = retireCommands(work)
  retireScripts(work)

  const retired = retiredRules(removedValues)
  const allow = work.config.extraAllow
  if (isStringList(allow) && allow.some((rule) => retired.includes(rule))) {
    setExtraAllow(work, allow.filter((rule) => !retired.includes(rule)), 'remove the retired `extraAllow` rules')
  }

  const vocabulary = carryLabels(work, facts)
  addTracker(work)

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
  const refusal = refusals.find((reason): reason is string => reason !== null)
  return refusal === undefined ? { ok: true, state: work } : { ok: false, reason: refusal }
}

export const legacyMigration: Migration = {
  version: '1.0',
  kind: 'breaking',
  summary: 'Retire the copied scripts and move to the seven labels',
  labels: true,
  apply,
}
