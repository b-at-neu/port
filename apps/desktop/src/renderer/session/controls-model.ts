// Pure option lists, the mode cycle and the usage and time readings for the controls box — no DOM, no IPC.
import type { SessionControls, SessionEffort, SessionModels } from '@/utils/hosting/controls'
import { SESSION_MODELS, type HostedSessionSnapshot, type PlanUsage, type SessionPermissionMode, type SessionRateLimit } from '@/types/hosting'
import type { UsageMeter } from '@/types/session'
import { EFFORT_NONE_REASON } from '@/renderer/session/controls-copy'

// Shift+Tab's own cycle: default (ask before edits) -> acceptEdits -> plan -> default.
export const MODE_CYCLE: readonly SessionPermissionMode[] = ['default', 'acceptEdits', 'plan']

export function nextMode(current: SessionPermissionMode): SessionPermissionMode {
  const index = MODE_CYCLE.indexOf(current)
  return MODE_CYCLE[(index + 1) % MODE_CYCLE.length] as SessionPermissionMode
}

interface ModeOption {
  readonly value: SessionPermissionMode
  readonly label: string
}

export const MODE_OPTIONS: readonly ModeOption[] = [
  { value: 'default', label: 'Ask before edits' },
  { value: 'acceptEdits', label: 'Accept edits' },
  { value: 'plan', label: 'Plan mode' },
]

interface ModelSelectOption {
  readonly value: string
  readonly label: string
}

// Radix Select.Item reserves "" for "no selection", so the "Default" sentinel is non-empty.
export const DEFAULT_SELECT_VALUE = '__default__'

// A null currentModel offers a leading "Default" option, only before any change has been made.
export function modelOptions(models: SessionModels, currentModel: string | null): readonly ModelSelectOption[] {
  if (models.kind !== 'ready') return []
  const options = models.models.map((model) => ({ value: model.value, label: model.displayName }))
  return currentModel === null ? [{ value: DEFAULT_SELECT_VALUE, label: 'Default' }, ...options] : options
}

// Empty when the chosen model lists no effort levels; the controls box disables the effort select then.
export function effortOptions(models: SessionModels, model: string | null): readonly SessionEffort[] {
  if (models.kind !== 'ready' || model === null) return []
  return models.models.find((candidate) => candidate.value === model)?.efforts ?? []
}

const LONG_CONTEXT_SUFFIX = '[1m]'
const DATE_SEGMENT = /^\d{8}$/
const VERSION_SEGMENT = /^\d+$/

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

export function readableModelId(id: string): string {
  const longContext = id.endsWith(LONG_CONTEXT_SUFFIX)
  const base = longContext ? id.slice(0, -LONG_CONTEXT_SUFFIX.length) : id
  const name = readableBaseId(base)
  return longContext && name !== base ? `${name} (1M context)` : name
}

function readableBaseId(id: string): string {
  if ((SESSION_MODELS as readonly string[]).includes(id)) return titleCase(id)
  if (!id.startsWith('claude-')) return id
  const segments = id.slice('claude-'.length).split('-').filter((segment) => !DATE_SEGMENT.test(segment))
  const words = segments.filter((segment) => !VERSION_SEGMENT.test(segment)).map(titleCase)
  if (words.length === 0) return id
  const version = segments.filter((segment) => VERSION_SEGMENT.test(segment)).join('.')
  return version === '' ? words.join(' ') : `${words.join(' ')} ${version}`
}

export function modelDisplayName(models: SessionModels, value: string | null): string {
  if (value === null) return 'Default'
  // Init reports resolved IDs while the supported list holds aliases, so a miss is common.
  const listed = models.kind === 'ready' ? models.models.find((candidate) => candidate.value === value) : undefined
  return listed?.displayName ?? readableModelId(value)
}

export function modeLabel(mode: SessionPermissionMode): string {
  return MODE_OPTIONS.find((option) => option.value === mode)?.label ?? mode
}

export function effortLabel(effort: SessionEffort | null): string {
  return effort === null ? 'Default' : effort.charAt(0).toUpperCase() + effort.slice(1)
}

interface ControlsBoxState {
  readonly mode: ModeOption
  readonly modelLabel: string
  readonly modelOptions: readonly ModelSelectOption[]
  readonly modelsPending: boolean
  readonly modelsUnavailable: string | null
  readonly effortLabel: string
  readonly effortOptions: readonly SessionEffort[]
  readonly effortDisabledReason: string | null
}

export function controlsBoxState(controls: SessionControls, models: SessionModels): ControlsBoxState {
  const efforts = effortOptions(models, controls.model)
  return {
    mode: { value: controls.permissionMode, label: modeLabel(controls.permissionMode) },
    modelLabel: modelDisplayName(models, controls.model),
    modelOptions: modelOptions(models, controls.model),
    modelsPending: models.kind === 'pending',
    modelsUnavailable: models.kind === 'unavailable' ? models.message : null,
    effortLabel: effortLabel(controls.effort),
    effortOptions: efforts,
    effortDisabledReason: efforts.length === 0 ? EFFORT_NONE_REASON : null,
  }
}

/** The newest unexpired rate-limit reading across every session — one subscription limit, so one reading speaks for all. */
function newestRateLimit(snapshots: readonly Pick<HostedSessionSnapshot, 'rateLimit'>[], now: Date): SessionRateLimit | null {
  let newest: SessionRateLimit | null = null
  for (const snapshot of snapshots) {
    const reading = snapshot.rateLimit
    if (reading === null) continue
    if (newest === null || reading.observedAt > newest.observedAt) newest = reading
  }
  if (newest === null) return null
  if (newest.resetsAt !== null && new Date(newest.resetsAt).getTime() <= now.getTime()) return null
  return newest
}

/** The 5-hour plan reading wins when it is usable and no weekly or overage limit binds; otherwise the event reading alone, as before. `null` hides the meter. */
export function usageMeterOf(snapshots: readonly Pick<HostedSessionSnapshot, 'rateLimit'>[], plan: PlanUsage | null, now: Date): UsageMeter | null {
  const event = newestRateLimit(snapshots, now)
  const eventOnly: UsageMeter | null = event === null ? null : { status: event.status, window: event.window, resetsAt: event.resetsAt, bar: null }
  if (plan === null) return eventOnly
  if (plan.fiveHour.resetsAt !== null && new Date(plan.fiveHour.resetsAt).getTime() <= now.getTime()) return eventOnly
  if (event !== null && event.status !== 'allowed' && event.window !== 'five-hour') return eventOnly

  const raw = Math.min(100, Math.max(0, Math.round(plan.fiveHour.percent)))
  const reached = raw >= 100 || (event?.status === 'rejected' && event.window === 'five-hour')
  const percent = reached ? 100 : raw

  const level = percent >= plan.meter.critical ? 'critical' : percent >= plan.meter.warning ? 'warning' : 'normal'
  const status = reached ? 'rejected' : level === 'critical' ? 'warning' : 'allowed'
  return { status, window: 'five-hour', resetsAt: plan.fiveHour.resetsAt, bar: { percent, level } }
}

/** A running session counts to `now`; an ended one to its last result or usage reading, or `null` when neither exists. */
export function sessionElapsedMs(snapshot: Pick<HostedSessionSnapshot, 'phase' | 'startedAt' | 'lastResult' | 'usage'>, now: Date): number | null {
  const started = new Date(snapshot.startedAt).getTime()
  if (snapshot.phase !== 'ended') return now.getTime() - started
  const endedAt = snapshot.lastResult?.at ?? snapshot.usage?.observedAt ?? null
  return endedAt === null ? null : new Date(endedAt).getTime() - started
}
