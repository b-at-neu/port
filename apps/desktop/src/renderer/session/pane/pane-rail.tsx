// DESIGN §4 PaneRail — the 44px icon column the session pane collapses to below `lg`; a click opens that tab over the page.
import { useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { focusElement } from '@/renderer/lib/focus-element'
import { PANE_DEFAULT_WIDTH } from '@/renderer/lib/pane-width'
import type { SessionPaneTab } from '@/types/router'
import { PANE_CLOSE_LABEL, PANE_RAIL_LABEL } from '@/renderer/session/pane/copy'
import { PANE_TABS } from '@/renderer/session/pane/model'

interface PaneRailProps {
  readonly tab: SessionPaneTab
  readonly onSelect: (tab: SessionPaneTab) => void
  /** Renders the body of the selected tab in the overlay while it is open, given a close that leaves focus where the body put it. */
  readonly children: (dismissOverlay: () => void) => ReactNode
  /** Pinned at the bottom of the overlay, below the tab body. */
  readonly footer: ReactNode
}

export function PaneRail({ tab, onSelect, children, footer }: PaneRailProps) {
  const [open, setOpen] = useState(false)
  const rail = useRef<HTMLElement>(null)
  const selected = PANE_TABS.find((candidate) => candidate.key === tab)

  function dismissOverlay(): void {
    setOpen(false)
  }

  function closeOverlay(): void {
    dismissOverlay()
    rail.current?.querySelector<HTMLButtonElement>(`button[data-tab="${tab}"]`)?.focus()
  }

  function pick(key: SessionPaneTab): void {
    if (open && key === tab) {
      closeOverlay()
      return
    }
    onSelect(key)
    setOpen(true)
  }

  function handleOverlayKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    closeOverlay()
  }

  return (
    <nav ref={rail} aria-label={PANE_RAIL_LABEL} data-slot="pane-rail" className="relative flex w-11 shrink-0 flex-col items-center gap-1 border-l border-border py-2 lg:hidden">
      {PANE_TABS.map(({ key, label, icon: Icon }) => (
        <Tooltip key={key}>
          <TooltipTrigger asChild>
            <Button
              data-tab={key}
              variant={open && key === tab ? 'secondary' : 'ghost'}
              size="small"
              aria-label={label}
              aria-pressed={open && key === tab}
              onClick={() => pick(key)}
            >
              <Icon aria-hidden="true" className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">{label}</TooltipContent>
        </Tooltip>
      ))}
      {open ? (
        <div
          ref={focusElement}
          role="complementary"
          aria-label={selected?.label}
          data-slot="pane-overlay"
          data-keeps-selection
          tabIndex={-1}
          onKeyDown={handleOverlayKeyDown}
          style={{ width: PANE_DEFAULT_WIDTH, maxWidth: 'calc(100vw - 44px)' }}
          className="absolute right-full top-0 z-20 flex h-full flex-col gap-3 overflow-y-auto border-l border-border bg-background p-4 shadow-lg outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium">{selected?.label}</span>
            <PaneCloseButton label={PANE_CLOSE_LABEL} onClick={closeOverlay} />
          </div>
          {children(dismissOverlay)}
          {footer}
        </div>
      ) : null}
    </nav>
  )
}
