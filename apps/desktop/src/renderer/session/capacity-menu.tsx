// The session header's "…" menu — session limit stepper, the usage notice, and Dismiss once ended.
import { useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/renderer/components/ui/button'
import { LimitStepper } from '@/renderer/components/limit-stepper'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/renderer/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { useAction } from '@/renderer/data/use-action'
import { capacityLine, usageNotice, usageSummary } from '@/renderer/session/rail-model'
import {
  CAPACITY_SET_FAILED,
  DISMISS_BUTTON,
  LIMIT_STEPPER_TITLE,
  USAGE_ALL_SESSIONS,
  USAGE_HEADING,
  USAGE_NONE,
  USAGE_THIS_SESSION,
  usageNoticeLines,
  usageSessionsLine,
  usageValue,
} from '@/renderer/session/copy'
import type { SessionUsage } from '@/utils/hosting/usage'
import { isRunningSession } from '@/utils/stage/live'

export function CapacityMenu({ usage, onDismiss, showDismiss }: { readonly usage: SessionUsage | null; readonly onDismiss: () => void; readonly showDismiss: boolean }) {
  const sessions = useIpcQuery('session.list')
  const capacity = useIpcQuery('session.capacity')
  const setCapacity = useAction('session.capacitySet')
  const client = useQueryClient()

  const open = (sessions.data ?? []).filter((s) => isRunningSession(s.phase)).length
  const limit = capacity.data?.limit ?? 4
  const ceiling = capacity.data?.ceiling ?? 8
  const notice = sessions.data !== undefined ? usageNotice(sessions.data, new Date()) : null
  const summary = sessions.data !== undefined ? usageSummary(usage, sessions.data) : null

  async function setLimit(next: number): Promise<void> {
    try {
      const saved = await setCapacity.run({ limit: Math.max(1, Math.min(ceiling, next)) })
      client.setQueryData(ipcQueryOptions('session.capacity').queryKey, saved)
    } catch {
      toast(CAPACITY_SET_FAILED)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="small" aria-label="Session menu">
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex flex-col gap-1 px-2 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small">Session limit</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <div>
                  <LimitStepper value={limit} min={1} max={ceiling} label="Session limit" onChange={(next) => void setLimit(next)} />
                </div>
              </TooltipTrigger>
              <TooltipContent>{LIMIT_STEPPER_TITLE}</TooltipContent>
            </Tooltip>
          </div>
          <span className="text-meta text-muted-foreground">{capacityLine(open, limit)}</span>
          {notice !== null
            ? (() => {
                const lines = usageNoticeLines(notice, new Date())
                return (
                  <div className="mt-1 flex flex-col gap-0.5 rounded-md bg-attention-pill px-2 py-1 text-meta text-attention-pill-foreground">
                    <span>{lines.main}</span>
                    <span>{lines.sub}</span>
                  </div>
                )
              })()
            : null}
        </div>
        <DropdownMenuSeparator />
        <div data-slot="usage-totals" className="flex flex-col gap-1 px-2 py-1.5">
          <span className="text-meta font-medium text-muted-foreground">{USAGE_HEADING}</span>
          {summary === null || (summary.session.sessions === 0 && summary.all.sessions === 0) ? (
            <span className="text-meta text-muted-foreground">{USAGE_NONE}</span>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-small">{USAGE_THIS_SESSION}</span>
                <span className="text-small tabular-nums">{usageValue(summary.session)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-small">{USAGE_ALL_SESSIONS}</span>
                <span className="text-small tabular-nums">{usageValue(summary.all)}</span>
              </div>
              <span className="text-meta text-muted-foreground">{usageSessionsLine(summary.all.sessions)}</span>
            </>
          )}
        </div>
        {showDismiss ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDismiss}>{DISMISS_BUTTON}</DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
