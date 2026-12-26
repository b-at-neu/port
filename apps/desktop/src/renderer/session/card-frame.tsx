// The shared shell of the analyze cards: a titled panel, an optional failure line, and a row of decisions.
import type { ReactNode } from 'react'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { analyzeAnswerFailed } from '@/renderer/session/analyze-copy'

interface CardFrameProps {
  readonly slot: string
  readonly heading: string
  readonly error: string | null
  readonly actions: ReactNode
  readonly children: ReactNode
}

export function CardFrame({ slot, heading, error, actions, children }: CardFrameProps) {
  return (
    <div data-slot={slot} className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{heading}</h3>
      </div>
      {children}
      {error !== null ? <p className="text-meta text-destructive">{analyzeAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>
    </div>
  )
}
