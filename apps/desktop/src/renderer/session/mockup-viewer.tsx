// A full-window viewer for one mockup of a set, with arrows and ←/→ to move through the set.
import type { KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/renderer/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { MOCKUP_NEXT, MOCKUP_PREVIOUS, mockupAlt, mockupCovers, mockupKeyHint, mockupPosition } from '@/renderer/session/copy'
import { mockupArrows, stepMockup, type ArrowState } from '@/renderer/session/mockup-viewer-model'
import type { MockupSet } from '@/utils/scope/mockups'

interface MockupViewerProps {
  readonly set: MockupSet
  readonly theme: 'light' | 'dark'
  readonly index: number
  readonly open: boolean
  readonly onIndexChange: (index: number) => void
  readonly onOpenChange: (open: boolean) => void
}

interface ArrowProps {
  readonly side: 'left' | 'right'
  readonly state: ArrowState
  readonly name: string
  readonly keyLabel: string
  readonly onStep: () => void
}

function Arrow({ side, state, name, keyLabel, onStep }: ArrowProps) {
  if (state === 'hidden') return null
  const disabled = state === 'disabled'
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={name}
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) onStep()
          }}
          className={`absolute top-1/2 size-10 -translate-y-1/2 ${side === 'left' ? 'left-4' : 'right-4'} ${disabled ? 'opacity-40' : ''}`}
        >
          <Icon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{mockupKeyHint(name, keyLabel)}</TooltipContent>
    </Tooltip>
  )
}

export function MockupViewer({ set, theme, index, open, onIndexChange, onOpenChange }: MockupViewerProps) {
  const count = set.mockups.length
  const shown = set.mockups[index]
  if (shown === undefined) return null
  const arrows = mockupArrows(index, count)
  const position = mockupPosition(index, count)

  function step(delta: -1 | 1) {
    onIndexChange(stepMockup(index, delta, count))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="mockup-viewer"
        onKeyDown={onKeyDown}
        className="h-screen w-screen max-h-none max-w-none overflow-hidden grid-rows-[auto_1fr] gap-0 rounded-none border-0 p-0 sm:max-w-none"
      >
        <div aria-live="polite" className="flex h-12 items-center gap-2 px-4 pr-12">
          <span className="min-w-0 truncate text-body" title={shown.label}>
            <DialogTitle className="inline text-body leading-normal">{shown.label}</DialogTitle>
            {count > 1 ? <span className="tabular-nums text-foreground-secondary"> · {position}</span> : null}
          </span>
          <DialogDescription className={shown.refs.length > 0 ? 'min-w-0 truncate text-small text-foreground-secondary' : 'sr-only'}>
            {shown.refs.length > 0 ? mockupCovers(shown.refs) : position}
          </DialogDescription>
        </div>
        <div className="relative flex min-h-0 items-center justify-center p-4">
          <img src={shown[theme].image} alt={theme === 'dark' ? mockupAlt(shown.label, 'dark') : shown.label} className="size-full rounded-lg border border-border object-contain" />
          <Arrow side="left" state={arrows.previous} name={MOCKUP_PREVIOUS} keyLabel="←" onStep={() => step(-1)} />
          <Arrow side="right" state={arrows.next} name={MOCKUP_NEXT} keyLabel="→" onStep={() => step(1)} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
