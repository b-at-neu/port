// The expanded body of a Needs you row, one branch per kind that has detail.
import { useState } from 'react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { LEFTOVER_HELP } from '@/renderer/actions/leftover/copy'
import { QuestionCard } from '@/renderer/session/question-card'
import { QUESTION_SKIPPED_MESSAGE } from '@/renderer/session/copy'
import { CLEANUP_FAILED_HELP, LAUNCH_FAILED_HELP, LAUNCH_FAILED_NO_DETAIL, SHARED_FILES_LABEL, STACK_LINK_HELP, usageLimitEntryLine } from '@/renderer/pages/needs-you/copy'
import { primaryLine } from '@/renderer/session/permission/copy'
import type { NeedsYouItem } from '@/types/board'

function StageQuestionCard({ item }: { readonly item: Extract<NeedsYouItem, { readonly kind: 'stage-question' }> }) {
  const [error, setError] = useState<string | null>(null)
  const answer = useActionMutation('session.questionAnswer')
  const skip = useActionMutation('session.permissionAnswer')

  async function send(answers: Record<string, string>): Promise<void> {
    setError(null)
    const result = await answer.perform({ sessionKey: item.sessionKey, permissionId: item.permissionId, answers })
    if (result === 'unreachable') setError('unreachable')
    else if (!result.ok) setError(result.kind)
  }

  return (
    <QuestionCard
      questions={item.questions}
      sending={answer.pending}
      error={error}
      onSend={(answers) => void send(answers)}
      onSkip={() => void skip.perform({ sessionKey: item.sessionKey, permissionId: item.permissionId, decision: 'deny', message: QUESTION_SKIPPED_MESSAGE })}
    />
  )
}

export function DetailBody({ item }: { readonly item: NeedsYouItem }) {
  if (item.kind === 'held' && item.held.contention !== null) {
    return (
      <div className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        <p>{SHARED_FILES_LABEL}</p>
        <ul className="list-inside list-disc">
          {item.held.contention.paths.map((path) => (
            <li key={path} className="font-mono">
              {path}
            </li>
          ))}
        </ul>
      </div>
    )
  }
  if (item.kind === 'usage-limit') {
    return (
      <ul className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        {item.entries.map((entry) => (
          <li key={entry.id}>{usageLimitEntryLine(item, entry)}</li>
        ))}
      </ul>
    )
  }
  if (item.kind === 'stage-question') {
    return (
      <div className="border-t border-border px-4 py-2">
        <StageQuestionCard item={item} />
      </div>
    )
  }
  if (item.kind === 'dispatch-failed') {
    return (
      <div className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        <p className="whitespace-pre-wrap break-words font-mono">{item.record.detail ?? LAUNCH_FAILED_NO_DETAIL}</p>
        <p>{item.record.leftover === null ? LAUNCH_FAILED_HELP : LEFTOVER_HELP}</p>
      </div>
    )
  }
  if (item.kind === 'stack-unlinked') {
    return (
      <div className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        <p className="whitespace-pre-wrap break-words font-mono">{item.failure.message}</p>
        <p>{STACK_LINK_HELP}</p>
      </div>
    )
  }
  if (item.kind === 'worktree-leftover') {
    return (
      <div className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        <p className="whitespace-pre-wrap break-words font-mono">{item.interrupted.worktree.path}</p>
        <p>{CLEANUP_FAILED_HELP}</p>
      </div>
    )
  }
  if (item.kind === 'session-permission') {
    return (
      <div className="border-t border-border px-4 py-2 text-meta text-muted-foreground">
        <p className="font-mono">
          {item.permission.toolName}: {primaryLine(item.permission.toolName, item.permission.input, item.root)}
        </p>
      </div>
    )
  }
  return null
}
