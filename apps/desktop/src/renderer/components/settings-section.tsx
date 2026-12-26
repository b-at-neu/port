// The plain section and row Settings tabs are built from (DESIGN §4): a title, then rows divided by a border line.
import type { ReactNode } from 'react'
import { cn } from '@/renderer/lib/utils'

interface SettingsSectionProps {
  readonly title: string
  readonly description?: string
  readonly actions?: ReactNode
  readonly children: ReactNode
  readonly className?: string
}

export function SettingsSection({ title, description, actions, children, className }: SettingsSectionProps) {
  return (
    <section data-slot="settings-section" className={cn('flex flex-col gap-1', className)}>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 text-body font-semibold wrap-anywhere text-foreground-secondary">{title}</h2>
        {actions !== undefined ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {description !== undefined ? <p className="text-small wrap-anywhere text-muted-foreground">{description}</p> : null}
      <div className="flex flex-col">{children}</div>
    </section>
  )
}

interface SettingsRowProps {
  readonly label: ReactNode
  readonly helper?: ReactNode
  readonly labelId?: string
  readonly children?: ReactNode
}

export function SettingsRow({ label, helper, labelId, children }: SettingsRowProps) {
  return (
    <div data-slot="settings-row" className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-3 last:border-b-0">
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5 wrap-anywhere">
        <span id={labelId} className="text-body text-foreground">
          {label}
        </span>
        {helper !== undefined ? <span className="text-small text-muted-foreground">{helper}</span> : null}
      </div>
      {children !== undefined ? <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">{children}</div> : null}
    </div>
  )
}
