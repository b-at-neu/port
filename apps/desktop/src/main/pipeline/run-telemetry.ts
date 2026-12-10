// Maps one committed run transition to at most one stage event. Never reads a number, title, path, branch or detail string into a payload.
import { isOpen } from '@/main/pipeline/runs'
import type { RunChange } from '@/types/stage-labels'
import type { Telemetry, TrackProps } from '@/types/telemetry'
import { DURATION_BUCKETS, bucketOf } from '@/utils/telemetry/properties'
import type { InterruptedReason, Run } from '@/utils/pipeline/ticket'

type FinishedOutcome = TrackProps<'stage_finished'>['outcome']
type InterruptedEventReason = TrackProps<'stage_interrupted'>['reason']

export type StageEvent =
  | { readonly event: 'stage_started'; readonly props: TrackProps<'stage_started'> }
  | { readonly event: 'stage_finished'; readonly props: TrackProps<'stage_finished'> }
  | { readonly event: 'stage_interrupted'; readonly props: TrackProps<'stage_interrupted'> }

export interface RunTransition {
  readonly change: RunChange | { readonly kind: 'run-start' }
  readonly before: Run | null
  readonly after: Run
  readonly reviewCycles: number
  /** When the run last opened, in epoch ms; `null` falls back to `run.startedAt`. */
  readonly openedAtMs: number | null
  readonly nowMs: number
}

type Mapped = { readonly event: 'stage_finished'; readonly value: FinishedOutcome } | { readonly event: 'stage_interrupted'; readonly value: InterruptedEventReason }

function closedWithHandback(run: Run): FinishedOutcome {
  return run.handback !== null ? 'handed_back' : 'failed'
}

const INTERRUPTION: Record<InterruptedReason, (run: Run) => Mapped> = {
  'no-handback': () => ({ event: 'stage_finished', value: 'no_handback' }),
  error: () => ({ event: 'stage_finished', value: 'failed' }),
  'cleanup-failed': (run) => ({ event: 'stage_finished', value: closedWithHandback(run) }),
  stopped: () => ({ event: 'stage_interrupted', value: 'user_stopped' }),
  quit: () => ({ event: 'stage_interrupted', value: 'app_quit' }),
  crash: () => ({ event: 'stage_interrupted', value: 'crash_recovery' }),
  'usage-limit': () => ({ event: 'stage_interrupted', value: 'budget_gate' }),
  network: () => ({ event: 'stage_interrupted', value: 'network' }),
  'superseded-by-merge': () => ({ event: 'stage_interrupted', value: 'superseded' }),
}

function closeOf(run: Run): Mapped {
  if (run.interruption !== null) return INTERRUPTION[run.interruption.reason](run)
  if (run.outcome === 'error') return { event: 'stage_finished', value: 'failed' }
  return { event: 'stage_finished', value: run.handback !== null ? 'handed_back' : 'no_handback' }
}

export function runTelemetryEvent(t: RunTransition): StageEvent | null {
  const { before, after, change } = t
  const wasOpen = before !== null && isOpen(before)
  const nowOpen = isOpen(after)
  const stage = after.agent
  const seconds = Math.max(0, (t.nowMs - (t.openedAtMs ?? Date.parse(after.startedAt))) / 1000)
  const duration = bucketOf(DURATION_BUCKETS, seconds)

  if (!wasOpen && nowOpen) {
    return change.kind === 'run-start' || change.kind === 'resumed' ? { event: 'stage_started', props: { stage, review_cycle: t.reviewCycles } } : null
  }
  if (change.kind === 'handback' && nowOpen && (change.outcome.kind === 'questions' || change.outcome.kind === 'blocked')) {
    return { event: 'stage_finished', props: { stage, outcome: change.outcome.kind, duration, review_cycle: t.reviewCycles } }
  }
  if (wasOpen && !nowOpen) {
    const mapped = closeOf(after)
    return mapped.event === 'stage_finished'
      ? { event: 'stage_finished', props: { stage, outcome: mapped.value, duration, review_cycle: t.reviewCycles } }
      : { event: 'stage_interrupted', props: { stage, reason: mapped.value, duration } }
  }
  return null
}

export interface RunTelemetry {
  observe(transition: Omit<RunTransition, 'openedAtMs' | 'nowMs'>): void
}

export function createRunTelemetry(telemetry: Pick<Telemetry, 'track'>, now: () => number): RunTelemetry {
  const openedAt = new Map<string, number>()
  return {
    observe(transition) {
      const nowMs = now()
      const { after } = transition
      const emitted = runTelemetryEvent({ ...transition, openedAtMs: openedAt.get(after.id) ?? null, nowMs })
      const wasOpen = transition.before !== null && isOpen(transition.before)
      if (!wasOpen && isOpen(after)) openedAt.set(after.id, nowMs)
      else if (wasOpen && !isOpen(after)) openedAt.delete(after.id)
      if (emitted === null) return
      switch (emitted.event) {
        case 'stage_started':
          telemetry.track('stage_started', emitted.props)
          return
        case 'stage_finished':
          telemetry.track('stage_finished', emitted.props)
          return
        case 'stage_interrupted':
          telemetry.track('stage_interrupted', emitted.props)
          return
      }
    },
  }
}
