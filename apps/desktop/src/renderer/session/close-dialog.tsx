// What Close session asks first (DESIGN §3 Session screen): keep or remove the worktree, confirm interrupting a stage run, or confirm abandoning a turn.
import { useState } from 'react'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import type { HostedSessionSnapshot, SessionKey, WorktreeChoice } from '@/types/hosting'
import { useCloseSession } from '@/renderer/session/actions'
import type { CloseFlow } from '@/renderer/session/model'
import {
  CLOSE_BUTTON,
  CLOSE_CONFIRM_NO,
  CLOSE_CONFIRM_PROMPT,
  CLOSE_DIALOG_TITLE,
  CLOSE_DIRTY_BODY,
  CLOSE_KEEP,
  CLOSE_REMOVE,
  CLOSE_REMOVE_ANYWAY,
  CLOSE_STAGE_NO,
  CLOSE_STAGE_TITLE,
  closeBody,
  closeStageBody,
} from '@/renderer/session/copy'

interface CloseDialogProps {
  readonly snapshot: HostedSessionSnapshot
  readonly flow: Exclude<CloseFlow, 'immediate'>
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

export function CloseDialog({ snapshot, flow, open, onOpenChange }: CloseDialogProps) {
  const [dirty, setDirty] = useState(false)
  const { close } = useCloseSession()
  const key: SessionKey = snapshot.sessionKey

  async function run(choice: WorktreeChoice): Promise<void> {
    onOpenChange(false)
    const result = await close(key, choice)
    if (result === 'unreachable' || result.ok || result.kind !== 'worktree-dirty') return
    setDirty(true)
    onOpenChange(true)
  }

  if (flow === 'stage-confirm') {
    return (
      <ConfirmDialog
        open={open}
        title={CLOSE_STAGE_TITLE}
        description={snapshot.stage === null ? undefined : closeStageBody(snapshot.stage.number)}
        confirmLabel={CLOSE_BUTTON}
        cancelLabel={CLOSE_STAGE_NO}
        onConfirm={() => void run('keep')}
        onCancel={() => onOpenChange(false)}
      />
    )
  }

  if (flow === 'working-confirm') {
    return <ConfirmDialog open={open} title={CLOSE_CONFIRM_PROMPT} confirmLabel={CLOSE_BUTTON} cancelLabel={CLOSE_CONFIRM_NO} onConfirm={() => void run('keep')} onCancel={() => onOpenChange(false)} />
  }

  const worktree = snapshot.workspace.worktree
  if (worktree === null) return null

  return (
    <ConfirmDialog
      open={open}
      title={CLOSE_DIALOG_TITLE}
      description={dirty ? CLOSE_DIRTY_BODY : closeBody(worktree.path, worktree.branch)}
      secondary={{ label: CLOSE_KEEP, onSelect: () => void run('keep') }}
      confirmLabel={dirty ? CLOSE_REMOVE_ANYWAY : CLOSE_REMOVE}
      onConfirm={() => void run(dirty ? 'force' : 'remove')}
      onCancel={() => onOpenChange(false)}
    />
  )
}
