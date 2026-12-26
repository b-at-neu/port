// DESIGN §4 ErrorBanner — a lucide icon, a message that names the fix, and
// an optional action. Renders inside the affected region (never a dialog) —
// a read failure is a region-local fact, not an app-wide interruption.
// The attention tone carries a warning that does not stop anything.
import { CircleAlert, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/renderer/lib/utils'
import { Button } from '@/renderer/components/ui/button'

interface ErrorBannerAction {
  readonly label: string
  readonly onClick: () => void
}

interface ErrorBannerProps {
  readonly message: ReactNode
  readonly action?: ErrorBannerAction
  readonly tone?: 'danger' | 'attention'
  readonly className?: string
}

export function ErrorBanner({ message, action, tone = 'danger', className }: ErrorBannerProps) {
  const attention = tone === 'attention'
  const Icon = attention ? TriangleAlert : CircleAlert
  return (
    <div role={attention ? 'status' : 'alert'} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-small', attention ? 'border-attention-pill bg-attention-pill text-attention-pill-foreground' : 'border-danger-pill bg-danger-pill text-danger-pill-foreground', className)}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <div className="min-w-0 flex-1 wrap-anywhere">{message}</div>
      {action !== undefined ? (
        <Button variant="outline" size="small" onClick={action.onClick} className="shrink-0">
          {action.label}
        </Button>
      ) : null}
    </div>
  )
}
