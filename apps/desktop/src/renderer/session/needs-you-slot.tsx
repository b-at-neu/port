// The one place above the composer where the session's oldest pending prompt is answered.
import { useState } from 'react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { PlanDecision } from '@/utils/hosting/controls'
import type { CardDecision } from '@/utils/flow/cards'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { QuestionCard } from '@/renderer/session/question-card'
import { PlanCard } from '@/renderer/session/plan-card'
import { DocumentsCard } from '@/renderer/session/documents-card'
import { PlanReviewCard } from '@/renderer/session/plan-review-card'
import { ProposalCard } from '@/renderer/session/proposal-card'
import { ReleaseNotesCard } from '@/renderer/session/release-notes-card'
import { BuildCard, MockupCard, ReadingCard } from '@/renderer/session/scope-step-cards'
import { PluginInstallCard, PluginsCard } from '@/renderer/session/plugin-cards'
import { PrimaryShortcutScope } from '@/renderer/components/primary-button'
import { SkillCard } from '@/renderer/session/skill-card'
import { WrapUpCard } from '@/renderer/session/wrap-up-card'
import { PLUGINS_DECLINED_MESSAGE, PLUGIN_INSTALL_DECLINED_MESSAGE } from '@/renderer/session/analyze-copy'
import { PermissionCard } from '@/renderer/session/permission/card'
import { permissionsFor } from '@/renderer/session/permission/queue'
import { needsYouOf } from '@/renderer/session/model'
import { modelDisplayName } from '@/renderer/session/controls-model'
import { cardAnswerError, QUESTION_SKIPPED_MESSAGE } from '@/renderer/session/copy'

export function NeedsYouSlot({ snapshot }: { readonly snapshot: HostedSessionSnapshot }) {
  const key = snapshot.sessionKey
  const questionAnswer = useActionMutation('session.questionAnswer')
  const planAnswer = useActionMutation('session.planAnswer')
  const cardAnswer = useActionMutation('session.cardAnswer')
  const permissionAnswer = useActionMutation('session.permissionAnswer')
  const picksAnswer = useActionMutation('session.picksAnswer')
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [planError, setPlanError] = useState<string | null>(null)
  const [documentsError, setDocumentsError] = useState<string | null>(null)
  const [cardError, setCardError] = useState<string | null>(null)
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

  async function answerCard(decision: CardDecision): Promise<void> {
    setCardError(null)
    const result = await cardAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, decision })
    if (result !== 'unreachable' && !result.ok) setCardError(cardAnswerError(result))
  }

  async function answerPicks(picked: readonly string[]): Promise<void> {
    setDocumentsError(null)
    const result = await picksAnswer.perform({ sessionKey: key, permissionId: permission.permissionId, picked: [...picked] })
    if (result !== 'unreachable' && !result.ok) setDocumentsError(result.kind)
  }

  const approve = (): void => void answerDocuments('allow-once', null)
  const decline = (message: string | null): void => void answerDocuments('deny', message)

  function renderCard() {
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
    if (interaction.kind === 'reading') {
      return <ReadingCard key={permission.permissionId} input={interaction.input} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'build') {
      return <BuildCard key={permission.permissionId} input={interaction.input} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'mockups') {
      return <MockupCard key={permission.permissionId} input={interaction.input} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'proposal') {
      return <ProposalCard key={permission.permissionId} proposal={interaction.input} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'release-notes') {
      return <ReleaseNotesCard key={permission.permissionId} input={interaction.input} subject={snapshot.flow?.subject ?? ''} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'plan-review') {
      return <PlanReviewCard key={permission.permissionId} plan={interaction.input.plan} {...(interaction.replanModel === undefined ? {} : { replanModel: modelDisplayName(snapshot.models, interaction.replanModel) })} sending={cardAnswer.pending} error={cardError} onDecide={(decision) => void answerCard(decision)} />
    }
    if (interaction.kind === 'plugins') {
      return <PluginsCard key={permission.permissionId} input={interaction.input} sending={permissionAnswer.pending} error={documentsError} onApprove={approve} onDecline={() => decline(PLUGINS_DECLINED_MESSAGE)} />
    }
    if (interaction.kind === 'plugin-install') {
      return <PluginInstallCard key={permission.permissionId} pick={interaction.pick} sending={permissionAnswer.pending} error={documentsError} onApprove={approve} onDecline={() => decline(PLUGIN_INSTALL_DECLINED_MESSAGE)} />
    }
    if (interaction.kind === 'skill') {
      return <SkillCard key={permission.permissionId} proposal={interaction.proposal} sending={permissionAnswer.pending} error={documentsError} onAdd={approve} onKeepEditing={(feedback) => decline(feedback)} />
    }
    if (interaction.kind === 'wrap-up') {
      return <WrapUpCard key={permission.permissionId} input={interaction.input} sending={picksAnswer.pending} error={documentsError} onAnswer={(picked) => void answerPicks(picked)} />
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

  return <PrimaryShortcutScope>{renderCard()}</PrimaryShortcutScope>
}
