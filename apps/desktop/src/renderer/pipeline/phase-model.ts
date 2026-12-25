// Pure: the tone a pipeline item's pill and dot paint, and the rows of the detail pane's phase list.
import type { PhaseTone } from '@/types/components'
import type { PhaseKey, PhaseSegment, TicketSessionLink } from '@/types/board'
import { PHASE_TABLE, phaseSegmentsOf, stageNameOf, stageRowOf } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'

export const NEEDS_YOU_TONE: PhaseTone = { palette: 'needs-you', fill: 'active', pulse: true }

interface PhaseToneInput {
  readonly view: TicketView
  /** Work is running on the item right now. */
  readonly active: boolean
  /** The stage itself is one the operator must act on (a gate), so the dot pulses in its own colour. */
  readonly waitingOnYou: boolean
  /** The operator is needed beyond what the label says: it overrides the phase colour with red. */
  readonly operatorNeeded: boolean
}

export function phaseTone({ view, active, waitingOnYou, operatorNeeded }: PhaseToneInput): PhaseTone {
  if (operatorNeeded) return NEEDS_YOU_TONE
  const { palette } = stageRowOf(view)
  const ring = view.status.kind === 'held' || (view.status.kind === 'queued' && !active)
  return { palette, fill: ring ? 'queued' : 'active', pulse: waitingOnYou }
}

/** A session's type chip paints the phase it ran in; one no phase claims takes the neutral idle palette. */
export function sessionTone(link: Pick<TicketSessionLink, 'phase'>): PhaseTone {
  return { palette: link.phase === null ? 'refresh' : PHASE_TABLE[link.phase].palette, fill: 'active', pulse: false }
}

export interface PhaseListRow {
  readonly phase: PhaseKey
  readonly segment: PhaseSegment
  readonly isCurrent: boolean
  /** The current phase reads as the stage's own name, every other as its phase name. */
  readonly label: string
}

export function phaseListRows(view: TicketView | null): readonly PhaseListRow[] {
  return phaseSegmentsOf(view).map((segment) => {
    const isCurrent = segment.state === 'current-working' || segment.state === 'current-attention'
    return { phase: segment.phase, segment, isCurrent, label: isCurrent ? stageNameOf(view) : PHASE_TABLE[segment.phase].name }
  })
}
