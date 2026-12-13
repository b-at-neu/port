// Every string the controls box renders.
import type { SessionRateLimit } from '@/types/hosting'

export const CONTROLS_STAGE_REASON = 'Set by the pipeline for this stage'
export const CONTROLS_STARTING_REASON = 'Waiting for the session to start.'
export const CONTROLS_CLOSING_REASON = 'This session is closing.'
export const CONTROLS_ENDED_REASON = 'This session has ended.'
export const EFFORT_NONE_REASON = 'This model has no effort levels.'

export const MODEL_CAPTION = 'Model'
export const MODE_CAPTION = 'Mode'
export const EFFORT_CAPTION = 'Effort'
export const COST_CAPTION = 'Cost'
export const TIME_CAPTION = 'Time'
export const CONTEXT_CAPTION = 'Context'
export const NO_READING = '—'
export const SAVING = 'Saving…'
export const MODELS_LOADING = 'Loading models…'

export function controlsChangeFailed(reason: string): string {
  return `Couldn't change the setting: ${reason}.`
}

const USAGE_LABELS: Readonly<Record<NonNullable<SessionRateLimit['window']> | 'unknown', string>> = {
  'five-hour': '5-hour usage',
  weekly: 'Weekly usage',
  'weekly-opus': 'Weekly Opus usage',
  'weekly-sonnet': 'Weekly Sonnet usage',
  overage: 'Extra usage',
  unknown: 'Usage',
}

export function usageLabel(window: SessionRateLimit['window']): string {
  return USAGE_LABELS[window ?? 'unknown']
}

export function usageResets(clock: string): string {
  return `resets ${clock}`
}

export function usagePercentResets(percent: number, clock: string): string {
  return `${String(percent)}% · ${usageResets(clock)}`
}

export const USAGE_NEARING = 'Nearing limit'
export const USAGE_REACHED = 'Limit reached'
export const USAGE_REACHED_LINE = 'New turns fail until it resets.'
