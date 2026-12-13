// The Ctrl/Cmd+Enter shortcut for a needs-you card: the scope clicks whichever primary button the card currently draws.
import type { KeyboardEvent, ReactNode } from 'react'
import { Command, CornerDownLeft } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { isMacPlatform } from '@/renderer/lib/platform'
import { isPrimaryChord } from '@/renderer/session/card-shortcut'
import { CARD_SHORTCUT_CTRL } from '@/renderer/session/copy'

const PRIMARY_SELECTOR = '[data-card-primary]'

interface CardPrimaryButtonProps {
  readonly disabled?: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}

export function CardPrimaryButton({ disabled, onClick, children }: CardPrimaryButtonProps) {
  const mac = isMacPlatform()
  return (
    <Button size="small" disabled={disabled} onClick={onClick} data-card-primary="" aria-keyshortcuts={mac ? 'Meta+Enter' : 'Control+Enter'}>
      {children}
      <kbd aria-hidden="true" className="inline-flex items-center gap-0.5 rounded-sm border border-current px-1 font-sans text-meta">
        {mac ? <Command className="size-3" /> : CARD_SHORTCUT_CTRL}
        <CornerDownLeft className="size-3" />
      </kbd>
    </Button>
  )
}

export function CardShortcutScope({ children }: { readonly children: ReactNode }) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!isPrimaryChord(event.nativeEvent, isMacPlatform())) return
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
    const primary = event.currentTarget.querySelector<HTMLButtonElement>(PRIMARY_SELECTOR)
    if (primary === null || primary.disabled) return
    event.preventDefault()
    primary.click()
  }

  return (
    <div className="contents" onKeyDown={handleKeyDown}>
      {children}
    </div>
  )
}
