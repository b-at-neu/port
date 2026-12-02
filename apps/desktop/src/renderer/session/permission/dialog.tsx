// The permission dialog — DESIGN §3, mounted once in ShellLayout, for sessions not on screen.
// Esc (or any other dismiss attempt) denies, never just closes.
import { useState } from 'react'
import { AlertDialog, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/renderer/components/ui/alert-dialog'
import { useAnswerPermission } from '@/renderer/actions/answer-permission'
import { excludingSession, pendingPermissionsOf } from '@/renderer/session/permission/queue'
import { useSelectedSessionKey } from '@/renderer/app/session-key'
import { useIpcQuery } from '@/renderer/data/query'
import { formatClock } from '@/renderer/lib/time'
import { sessionDisplayLabel } from '@/utils/hosting/label'
import { folderLabel } from '@/utils/workspace/label'
import type { QueuedPermission } from '@/types/permission'
import type { RepositoryEntry } from '@/utils/repos'
import { AnswerButtons, useArmDelay } from '@/renderer/session/permission/answer-buttons'
import { PermissionFullInput, PermissionLeadLines, PermissionPrimary } from '@/renderer/session/permission/details'
import { contextLine, formatInput, headingText, IPC_FAILURE_MESSAGE, OTHER_SESSION_LINE, primaryLine, protectedPathLine } from '@/renderer/session/permission/copy'

function repoLabelFor(repos: readonly RepositoryEntry[] | undefined, repoId: string): string {
  const entry = repos?.find((candidate) => candidate.id === repoId)
  if (entry === undefined) return repoId
  return 'config' in entry ? entry.config.repo : entry.displayName
}

export function PermissionDialog() {
  const sessions = useIpcQuery('session.list')
  const selectedKey = useSelectedSessionKey()
  const repos = useIpcQuery('repos.list')
  const items = excludingSession(pendingPermissionsOf(sessions.data ?? []).items, selectedKey)
  const current = items[0]

  if (current === undefined) return <AlertDialog open={false} />

  const repoLabel = current.repoId !== null ? repoLabelFor(repos.data?.ok === true ? repos.data.repositories : undefined, current.repoId) : folderLabel(current.folder)
  return (
    <AlertDialog open>
      <PermissionPrompt key={current.permission.permissionId} item={current} total={items.length} otherSession={selectedKey !== null} repoLabel={repoLabel} />
    </AlertDialog>
  )
}

interface PermissionPromptProps {
  readonly item: QueuedPermission
  readonly total: number
  readonly otherSession: boolean
  readonly repoLabel: string
}

function PermissionPrompt({ item, total, otherSession, repoLabel }: PermissionPromptProps) {
  const { permission } = item
  const [message, setMessage] = useState('')
  const { armed, armRef } = useArmDelay()
  const { answer, sending, failed } = useAnswerPermission()
  const sessionLabel = sessionDisplayLabel({ title: item.title, origin: item.origin }, repoLabel)
  const started = formatClock(item.startedAt, new Date())
  const formatted = formatInput(permission.input)

  function deny(): void {
    void answer(item, 'deny', message)
  }

  return (
    <AlertDialogContent
      ref={armRef}
      showCloseButton={false}
      onEscapeKeyDown={(event) => {
        event.preventDefault()
        deny()
      }}
    >
      <AlertDialogHeader>
        {otherSession ? <p className="text-small text-attention-pill-foreground">{OTHER_SESSION_LINE}</p> : null}
        {permission.protectedPath !== null ? <p className="text-small font-medium">{protectedPathLine(permission.protectedPath)}</p> : null}
        <AlertDialogTitle>{headingText(permission)}</AlertDialogTitle>
        <p className="text-small text-muted-foreground">{contextLine(sessionLabel, started, permission.agentId, 1, total)}</p>
      </AlertDialogHeader>

      <PermissionLeadLines permission={permission} />
      <PermissionPrimary primary={primaryLine(permission.toolName, permission.input)} />
      <PermissionFullInput formatted={formatted} message={message} onMessage={setMessage} />

      {failed ? (
        <p role="alert" className="text-small text-danger-pill-foreground">
          {IPC_FAILURE_MESSAGE}
        </p>
      ) : null}

      <AlertDialogFooter>
        <AnswerButtons permission={permission} inputRenderable={formatted.ok} armed={armed} sending={sending} autoFocusDeny onAnswer={(decision) => void answer(item, decision, message)} />
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
