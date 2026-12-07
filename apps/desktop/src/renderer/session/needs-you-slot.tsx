// The one place above the composer where the session's oldest pending prompt is answered.
import { useState } from 'react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { PlanDecision, ProposalDecision } from '@/utils/hosting/controls'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { QuestionCard } from '@/renderer/session/question-card'
import { PlanCard } from '@/renderer/session/plan-card'
import { DocumentsCard } from '@/renderer/session/documents-card'
import { ProposalCard } from '@/renderer/session/proposal-card'
import { PermissionCard } from '@/renderer/session/permission/card'
import { permissionsFor } from '@/renderer/session/permission/queue'
import { needsYouOf } from '@/renderer/session/model'
import { QUESTION_SKIPPED_MESSAGE } from '@/renderer/session/copy'

export function NeedsYouSlot({ snapshot }: { readonly snapshot: HostedSessionSnapshot }) {
  const key = snapshot.sessionKey
  const questionAnswer = useActionMutation('session.questionAnswer')
  const planAnswer = useActionMutation('session.planAnswer')
  const proposalAnswer = useActionMutation('session.proposalAnswer')
  const permissionAnswer = useActionMutation('session.permissionAnswer')
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [planError, setPlanError] = useState<string | null>(null)
  const [documentsError, setDocumentsError] = useState<string | null>(null)
  const [proposalError, setProposalError] = useState<string | null>(null)
  const needsYou = needsYouOf(snapshot)

  if (needsYou === null) return null
  const { permission } = needsYou

  if (needsYou.kind === 'permission') {
    const item = permissionsFor(snapshot).find((candidate) => candidate.permission.permissionId === permission.permissionId)
    return item === undefined ? null : <PermissionCard key={permission.permissionId} item={item} total={snapshot.pendingPermissions.length} />
  }

  const { interaction } = needsYou

  async function handleQuestionSend(answers: Record<string, string>): Promise<void> {
    setQuestionError(null)
    const result = await questionAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, answers })
    if (result !== 'unreachable' && !result.ok) setQuestionError(result.kind)
  }

  async function handleQuestionSkip(): Promise<void> {
    await permissionAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, decision: 'deny', message: QUESTION_SKIPPED_MESSAGE })
  }

  async function answerPlan(decision: PlanDecision): Promise<void> {
    setPlanError(null)
    const result = await planAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, decision })
    if (result !== 'unreachable' && !result.ok) setPlanError(result.kind)
  }

  async function answerDocuments(decision: 'allow-once' | 'deny', message: string | null): Promise<void> {
    setDocumentsError(null)
    const result = await permissionAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, decision, message })
    if (result !== 'unreachable' && !result.ok) setDocumentsError(result.kind)
  }

  async function answerProposal(decision: ProposalDecision): Promise<void> {
    setProposalError(null)
    const result = await proposalAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, decision })
    if (result !== 'unreachable' && !result.ok) setProposalError(result.kind)
  }

  if (interaction.kind === 'question') {
    return <QuestionCard key={permission.permissionId} questions={interaction.questions} sending={questionAnswer.pending} error={questionError} onSend={(answers) => void handleQuestionSend(answers)} onSkip={() => void handleQuestionSkip()} />
  }
  if (interaction.kind === 'documents') {
    return (
      <DocumentsCard
        key={permission.permissionId}
        documents={interaction.documents}
        report={interaction.report}
        sending={permissionAnswer.pending}
        error={documentsError}
        onWrite={() => void answerDocuments('allow-once', null)}
        onKeepEditing={(feedback) => void answerDocuments('deny', feedback)}
      />
    )
  }
  if (interaction.kind === 'proposal') {
    return <ProposalCard key={permission.permissionId} proposal={interaction.proposal} sending={proposalAnswer.pending} error={proposalError} onDecide={(decision) => void answerProposal(decision)} />
  }
  return (
    <PlanCard
      key={permission.permissionId}
      plan={interaction.plan}
      sending={planAnswer.pending}
      error={planError}
      onApprove={(mode) => void answerPlan({ kind: 'approve', mode })}
      onKeepPlanning={(feedback) => void answerPlan({ kind: 'keep-planning', feedback })}
    />
  )
}
