// A side panel with one shared, resizable width. A callback ref focuses it on mount so onKeyDown catches
// Escape — no global listener, no useEffect.
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react'
import { commitPaneWidth, getPaneWidth, setPaneWidth, usePaneWidth } from '@/renderer/components/detail-pane-width'
import { PAGE_MIN_WIDTH, PANE_DEFAULT_WIDTH, PANE_MAX_WIDTH, PANE_MIN_WIDTH, clampPaneWidth, keyStep } from '@/renderer/lib/pane-width'
import { cn } from '@/renderer/lib/utils'

interface DetailPaneProps {
  /** Binds Esc to close; without it Esc is left to whatever else is focused. */
  readonly onClose?: () => void
  /** Focus the pane when it mounts (default). Off for a pane that is always open. */
  readonly focusOnMount?: boolean
  readonly children: ReactNode
  readonly className?: string
  /** Merged onto the pane's outer element, e.g. to hide it below a breakpoint. */
  readonly rootClassName?: string
  readonly pageMinWidth?: number
  readonly 'aria-label'?: string
  readonly 'data-slot'?: string
  readonly 'data-ticket'?: number
}

// Module-level so its identity is stable and React calls it only on attach.
function focusElement(el: HTMLDivElement | null): void {
  el?.focus()
}

interface Measured {
  readonly paneRect: DOMRect
  readonly containerWidth: number
}

function measure(handle: HTMLElement): Measured | null {
  const pane = handle.parentElement
  const container = pane?.parentElement
  if (!pane || !container) return null
  return { paneRect: pane.getBoundingClientRect(), containerWidth: container.getBoundingClientRect().width }
}

export function DetailPane({ onClose, focusOnMount = true, children, className, rootClassName, pageMinWidth = PAGE_MIN_WIDTH, 'aria-label': ariaLabel, 'data-slot': dataSlot, 'data-ticket': dataTicket }: DetailPaneProps) {
  const width = usePaneWidth()

  function handlePaneKeyDown(event: KeyboardEvent): void {
    if (onClose !== undefined && event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.dataset.dragging = ''
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const measured = measure(event.currentTarget)
    if (measured === null) return
    setPaneWidth(clampPaneWidth({ requested: measured.paneRect.right - event.clientX, containerWidth: measured.containerWidth, pageMinWidth }))
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (event.currentTarget.dataset.dragging === undefined) return
    delete event.currentTarget.dataset.dragging
    commitPaneWidth(getPaneWidth())
  }

  function handleHandleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const measured = measure(event.currentTarget)
    if (measured === null) return
    const next = keyStep(event.key, event.shiftKey, measured.paneRect.width, { containerWidth: measured.containerWidth, pageMinWidth })
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    commitPaneWidth(next)
  }

  function handleDoubleClick(event: MouseEvent<HTMLDivElement>): void {
    const measured = measure(event.currentTarget)
    if (measured === null) return
    commitPaneWidth(clampPaneWidth({ requested: PANE_DEFAULT_WIDTH, containerWidth: measured.containerWidth, pageMinWidth }))
  }

  return (
    <div
      ref={focusOnMount ? focusElement : undefined}
      role="complementary"
      aria-label={ariaLabel}
      data-slot={dataSlot}
      data-ticket={dataTicket}
      data-keeps-selection
      tabIndex={-1}
      onKeyDown={handlePaneKeyDown}
      style={{ width, minWidth: PANE_MIN_WIDTH, maxWidth: `calc(100% - ${pageMinWidth}px)` }}
      className={cn('relative flex shrink-0 border-l border-border outline-none', 'animate-in fade-in-0 slide-in-from-right-1 duration-150 ease-out', rootClassName)}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={PANE_MIN_WIDTH}
        aria-valuemax={PANE_MAX_WIDTH}
        aria-valuenow={Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, width))}
        data-keeps-selection
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={handleHandleKeyDown}
        onDoubleClick={handleDoubleClick}
        className="group absolute -left-2 top-0 z-10 flex h-full w-6 cursor-col-resize touch-none select-none outline-none"
      >
        <div className="ml-2 h-full w-0.5 group-hover:bg-ring group-focus-visible:bg-ring group-data-[dragging]:bg-ring" />
      </div>
      <div className={cn('flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4', className)}>{children}</div>
    </div>
  )
}
