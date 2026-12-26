// The Activity tab's Running rows — foreground subagents and background tasks, the latter with Stop and its confirm.
import type { ReactNode } from 'react'
import { Bot, SquareTerminal, Wrench } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { BackgroundTask, SessionKey } from '@/types/hosting'
import { taskStopToast } from '@/renderer/session/outcomes'
import { TASK_KEEP_RUNNING, TASK_STOP_BUTTON, TASK_STOP_PENDING, TASK_STOP_TITLE, taskStopBody } from '@/renderer/session/copy'
import { SUBAGENT_FALLBACK_TAG } from '@/renderer/session/pane/activity-copy'
import type { RunningRow } from '@/renderer/session/pane/activity-model'

function TaskIcon({ type, className }: { readonly type: string; readonly className: string }) {
  if (type === 'bash') return <SquareTerminal aria-hidden="true" className={className} />
  if (type === 'agent') return <Bot aria-hidden="true" className={className} />
  return <Wrench aria-hidden="true" className={className} />
}

function RowFrame({ icon, description, tag, children }: { readonly icon: ReactNode; readonly description: string; readonly tag: string; readonly children?: ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-2 text-small">
      {icon}
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="min-w-0 flex-1 truncate">{description}</span>
        </TooltipTrigger>
        <TooltipContent className="wrap-anywhere">{description}</TooltipContent>
      </Tooltip>
      <span className="max-w-[40%] shrink-0 truncate rounded bg-muted px-1 font-mono text-meta text-muted-foreground" title={tag}>
        {tag}</span>
      {children}
    </div>
  )
}

function TaskRow({ sessionKey, task }: { readonly sessionKey: SessionKey; readonly task: BackgroundTask }) {
  const { request, pending, confirmDialog } = useActionMutation('session.taskStop', {
    confirm: () => ({ title: TASK_STOP_TITLE, description: taskStopBody(task.description), cancelLabel: TASK_KEEP_RUNNING, confirmLabel: TASK_STOP_BUTTON }),
    toast: { pending: TASK_STOP_PENDING, result: (result) => taskStopToast(result) },
  })

  return (
    <RowFrame icon={<TaskIcon type={task.type} className="size-3.5 shrink-0 text-muted-foreground" />} description={task.description} tag={task.type}>
      <Button variant="ghost" size="small" disabled={pending} onClick={() => request({ sessionKey, taskId: task.taskId })} aria-busy={pending} className="shrink-0">
        Stop
      </Button>
      {confirmDialog}
    </RowFrame>
  )
}

export function RunningList({ sessionKey, rows }: { readonly sessionKey: SessionKey; readonly rows: readonly RunningRow[] }) {
  return (
    <div className="flex flex-col divide-y divide-border">
      {rows.map((row) =>
        row.kind === 'task' ? (
          <TaskRow key={row.key} sessionKey={sessionKey} task={row.task} />
        ) : (
          <RowFrame key={row.key} icon={<Bot aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />} description={row.description} tag={row.subagentType ?? SUBAGENT_FALLBACK_TAG} />
        ),
      )}
    </div>
  )
}
