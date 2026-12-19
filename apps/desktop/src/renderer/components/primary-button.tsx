// The Ctrl/Cmd+Enter shortcut: the primary button carries a chip, and a scope or dialog clicks whichever primary it currently draws.
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { isMacPlatform } from '@/renderer/lib/platform'
import { isPrimaryChord, primaryChordLabel } from '@/renderer/lib/primary-chord'

const PRIMARY_SELECTOR = '[data-primary]'

type PrimaryButtonProps = Omit<ComponentProps<typeof Button>, 'variant' | 'asChild'>

export function PrimaryButton({ children, ...props }: PrimaryButtonProps) {
  const mac = isMacPlatform()
  return (
    <Button variant="default" data-primary="" aria-keyshortcuts={mac ? 'Meta+Enter' : 'Control+Enter'} {...props}>
      {children}
      <kbd aria-hidden="true" className="ml-0.5 font-sans text-meta opacity-70">
        {primaryChordLabel(mac)}
      </kbd>
    </Button>
  )
}

type ChoiceButtonProps = PrimaryButtonProps & { readonly primary: boolean }

/** A button that is the primary (chip, shortcut target) when `primary`, otherwise an outline button. */
export function ChoiceButton({ primary, children, ...props }: ChoiceButtonProps) {
  if (primary) return <PrimaryButton {...props}>{children}</PrimaryButton>
  return (
    <Button variant="outline" {...props}>
      {children}
    </Button>
  )
}

/** Clicks the primary button under the handler's element when the chord is pressed inside it, unless it is disabled. */
export function firePrimary(event: KeyboardEvent<HTMLElement>): void {
  if (event.defaultPrevented) return
  if (!isPrimaryChord(event.nativeEvent, isMacPlatform())) return
  if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
  const primary = event.currentTarget.querySelector<HTMLButtonElement>(PRIMARY_SELECTOR)
  if (primary === null || primary.disabled) return
  event.preventDefault()
  primary.click()
}

export function PrimaryShortcutScope({ children }: { readonly children: ReactNode }) {
  return (
    <div className="contents" onKeyDown={firePrimary}>
      {children}
    </div>
  )
}
