// Narrows `AskUserQuestion`/`ExitPlanMode` canUseTool calls away from the
// generic dialog, and builds the PermissionResults their answers send back.
import { isRecord } from '@/utils/guards'
import { pluginPick, recommendPluginsInput, skillProposal, wrapUpInput } from '@/utils/analyze/schemas'
import { flowToolName, type FlowCardTool } from '@/main/sessions/hosting/flow-policy'
import type { ProposedDocument } from '@/types/analyze'
import type { AskQuestion, AskQuestionOption, PendingInteraction } from '@/utils/hosting/controls'
import { parseCard, type CardDecision, type FlowCard } from '@/utils/flow/cards'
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

function narrowRecommendPlugins(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const parsed = recommendPluginsInput.safeParse(input)
  return parsed.success ? { kind: 'plugins', input: parsed.data } : null
}

function narrowInstallPlugin(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const parsed = pluginPick.safeParse(input)
  return parsed.success ? { kind: 'plugin-install', pick: parsed.data } : null
}

function narrowProposeSkill(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const parsed = skillProposal.safeParse(input)
  return parsed.success ? { kind: 'skill', proposal: parsed.data } : null
}

function narrowWrapUp(input: Readonly<Record<string, unknown>>): PendingInteraction | null {
  const parsed = wrapUpInput.safeParse(input)
  return parsed.success ? { kind: 'wrap-up', input: parsed.data } : null
}

// `toolName` is read verbatim from the SDK's own canUseTool call, never namespace-qualified, so a flow's own tool arrives as its `mcp__port_flow__` name.
export function narrowInteraction(toolName: string, input: Readonly<Record<string, unknown>>, cards: Readonly<Record<string, FlowCardTool>> = {}): PendingInteraction | null {
  const card = cards[toolName]
  if (card !== undefined) {
    const parsed = parseCard(card.kind, input)
    return parsed.ok ? parsed.card : null
  }
  if (toolName === 'AskUserQuestion') return narrowAskUserQuestion(input)
  if (toolName === 'ExitPlanMode') return narrowExitPlanMode(input)
  if (toolName === flowToolName('propose_documents')) return narrowProposeDocuments(input)
  if (toolName === flowToolName('recommend_plugins')) return narrowRecommendPlugins(input)
  if (toolName === flowToolName('install_plugin')) return narrowInstallPlugin(input)
  if (toolName === flowToolName('propose_skill')) return narrowProposeSkill(input)
  if (toolName === flowToolName('wrap_up')) return narrowWrapUp(input)
  return null
}

/** The message a card's non-approving decision sends back to the agent. */
export function cardDenyResult(card: FlowCard, decision: Exclude<CardDecision, { kind: 'approve' | 'publish' }>, toolUseID: string): PermissionResult {
  return { behavior: 'deny', message: cardDenyMessage(card, decision), toolUseID }
}

const REVISE_TOOLS: Readonly<Record<FlowCard['kind'], string>> = { reading: 'confirm_reading', build: 'propose_build', proposal: 'propose_tickets', mockups: 'show_mockups', 'release-notes': 'propose_release_notes', 'plan-review': 'present_plan' }

function cardDenyMessage(card: FlowCard, decision: Exclude<CardDecision, { kind: 'approve' | 'publish' }>): string {
  if (decision.kind === 'recut') return `The operator wants this as ${decision.shape === 'epic' ? 'an epic' : 'one ticket'}. Re-cut it and call propose_tickets again.`
  if (decision.kind === 'replan') return 'The operator moved this ticket to a stronger model. This session is over: end your turn.'
  if (decision.kind === 'overrule') return 'The operator considers this major. Call propose_build again with major: true, and the components, data flow and trade-offs.'
  if (card.kind === 'reading') return `The operator corrected your reading: ${decision.feedback}\nRevise it, then call confirm_reading again.`
  if (card.kind === 'mockups') return `The operator wants changes to the mockups: ${decision.feedback}\nRevise them, then call show_mockups again.`
  return `The operator wants changes: ${decision.feedback}\nKeep working, then call ${REVISE_TOOLS[card.kind]} again.`
}

/** The wrap-up answer the tool handler reads back: the finding ids the operator picked. */
export function picksResult(input: Readonly<Record<string, unknown>>, picked: readonly string[], toolUseID: string): PermissionResult {
  return { behavior: 'allow', updatedInput: { ...input, picked }, toolUseID }
}

/** Interactions whose approval is an `allow-once` the tool handler then acts on. */
export function isApprovalInteraction(interaction: PendingInteraction): boolean {
  return interaction.kind === 'documents' || interaction.kind === 'plugins' || interaction.kind === 'plugin-install' || interaction.kind === 'skill'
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
