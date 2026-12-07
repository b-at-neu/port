// Narrows `AskUserQuestion`/`ExitPlanMode` canUseTool calls away from the
// generic dialog, and builds the PermissionResults their answers send back.
import { isRecord } from '@/utils/guards'
import { PROPOSE_TOOL, flowToolName } from '@/main/sessions/hosting/flow-policy'
import type { ProposedDocument } from '@/types/analyze'
import type { AskQuestion, AskQuestionOption, PendingInteraction, ProposalDecision } from '@/utils/hosting/controls'
import { ticketProposal } from '@/utils/scope/proposal'
import type { PermissionResult, PermissionUpdate } from '@/main/platform/sdk'

function narrowOption(value: unknown): AskQuestionOption | null {
  if (!isRecord(value) || typeof value['label'] !== 'string' || value['label'] === '') return null
  const description = value['description']
  return { label: value['label'], description: typeof description === 'string' ? description : null }
}

function narrowQuestion(value: unknown): AskQuestion | null {
  if (!isRecord(value) || typeof value['question'] !== 'string' || typeof value['header'] !== 'string') return null
  const rawOptions = value['options']
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return null
  const options: AskQuestionOption[] = []
  for (const raw of rawOptions) {
    const option = narrowOption(raw)
    if (option === null) return null
    options.push(option)
  }
  return { question: value['question'], header: value['header'], multiSelect: value['multiSelect'] === true, options }
}

function narrowAskUserQuestion(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const rawQuestions = input['questions']
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return null
  const questions: AskQuestion[] = []
  for (const raw of rawQuestions) {
    const question = narrowQuestion(raw)
    if (question === null) return null
    questions.push(question)
  }
  return { kind: 'question', questions }
}

function narrowExitPlanMode(input: Readonly<Record<string, unknown>>): PendingInteraction {
  // The CLI injects `plan` at runtime; a missing or non-string value falls back to null.
  const plan = input['plan']
  return { kind: 'plan', plan: typeof plan === 'string' ? plan : null }
}

function narrowProposeDocuments(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const raw = input['documents']
  const report = input['report']
  if (!Array.isArray(raw) || raw.length === 0 || typeof report !== 'string' || report === '') return null
  const documents: ProposedDocument[] = []
  for (const item of raw) {
    if (!isRecord(item)) return null
    const { kind, path, content } = item
    if ((kind !== 'engineering' && kind !== 'design') || typeof path !== 'string' || typeof content !== 'string') return null
    documents.push({ kind, path, content })
  }
  return { kind: 'documents', documents, report }
}

// `toolName` is read verbatim from the SDK's own canUseTool call, never namespace-qualified, so a flow's own tool arrives as its `mcp__port_flow__` name.
export function narrowInteraction(toolName: string, input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  if (toolName === 'AskUserQuestion') return narrowAskUserQuestion(input)
  if (toolName === 'ExitPlanMode') return narrowExitPlanMode(input)
  if (toolName === flowToolName('propose_documents')) return narrowProposeDocuments(input)
  if (toolName === flowToolName(PROPOSE_TOOL)) {
    const parsed = ticketProposal.safeParse(input)
    return parsed.success ? { kind: 'proposal', proposal: parsed.data } : null
  }
  return null
}

export function proposalDenyResult(decision: Exclude<ProposalDecision, { kind: 'create' }>, toolUseID: string): PermissionResult {
  const message =
    decision.kind === 'recut'
      ? `The operator wants this as ${decision.shape === 'epic' ? 'an epic' : 'one ticket'}. Re-cut it and call propose_tickets again.`
      : `The operator wants changes: ${decision.feedback}\nKeep working, then call propose_tickets again.`
  return { behavior: 'deny', message, toolUseID }
}

export function questionResult(input: Readonly<Record<string, unknown>>, answers: Readonly<Record<string, string>>, toolUseID: string): PermissionResult {
  return { behavior: 'allow', updatedInput: { ...input, answers }, toolUseID }
}

export function planApproveResult(input: Readonly<Record<string, unknown>>, mode: 'default' | 'acceptEdits', toolUseID: string): PermissionResult {
  const update: PermissionUpdate = { type: 'setMode', mode, destination: 'session' }
  return { behavior: 'allow', updatedInput: input, updatedPermissions: [update], toolUseID }
}

export function planKeepResult(feedback: string, toolUseID: string): PermissionResult {
  return { behavior: 'deny', message: feedback, toolUseID }
}

export function questionTextsOf(interaction: Extract<PendingInteraction, { kind: 'question' }>): readonly string[] {
  return interaction.questions.map((question) => question.question)
}

export function answersMatch(interaction: Extract<PendingInteraction, { kind: 'question' }>, answers: Readonly<Record<string, string>>): boolean {
  const expected = questionTextsOf(interaction)
  const provided = Object.keys(answers)
  if (expected.length !== provided.length) return false
  return expected.every((text) => Object.prototype.hasOwnProperty.call(answers, text))
}
