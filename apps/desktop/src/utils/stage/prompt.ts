import type { PipelineItemKind } from '@/types/github'
import type { StageAgent } from '@/types/tick'
import type { TicketView } from '@/utils/pipeline/stages'

export const STAGE_PROMPT_NAMES: Readonly<Record<StageAgent, string>> = { plan: 'Plan', impl: 'Implementation', review: 'Review', revise: 'Revision' }
export const KIND_PROMPT_NAMES: Readonly<Record<PipelineItemKind, string>> = { issue: 'issue', 'pull-request': 'pull request' }

export type StageMode = 'fresh' | 'revision' | 'implement' | 'review' | 'revise' | 'refresh'

/** The prompt mode of a dispatched ticket, from its stage and status; a hint only, since every pre-flight still reads the ticket. `merge` is never dispatched. */
export function stageModeOf(view: TicketView): StageMode {
  switch (view.stage) {
    case 'plan':
      return view.status.kind === 'queued' && view.status.reason === 'changes-requested' ? 'revision' : 'fresh'
    case 'implement':
      return 'implement'
    case 'review':
    case 'merge':
      return 'review'
    case 'revise':
      return 'revise'
    case 'refresh':
      return 'refresh'
  }
}

const CONTEXT_OPEN = '<port-stage-context>'
const CONTEXT_CLOSE = '</port-stage-context>'
const INSTRUCTIONS_CLOSE = '</port-stage-instructions>'

export const STAGE_SYSTEM_PREAMBLE = 'You are a port pipeline stage agent. Your stage context and full instructions follow. Follow them exactly.'

export interface ComposeStageSystemPromptParams {
  readonly context: readonly (readonly [key: string, value: string])[]
  readonly instructions: string
  readonly source: string
}

/** The stage context and instructions live in the system prompt, which survives compaction; the first message is only the dispatch line. */
export function composeStageSystemPrompt(params: ComposeStageSystemPromptParams): string {
  const context = params.context.map(([key, value]) => `${key}: ${value}`).join('\n')
  const source = params.source.replaceAll('"', "'")
  return `${STAGE_SYSTEM_PREAMBLE}\n\n${CONTEXT_OPEN}\n${context}\n${CONTEXT_CLOSE}\n\n<port-stage-instructions source="${source}">\n${params.instructions}\n${INSTRUCTIONS_CLOSE}`
}

/** A dispatch line that carries no instructions block gets the saved system prompt's blocks appended, so the transcript card can show them; any other text is returned as it is. */
export function withStageInstructions(firstMessage: string, systemPrompt: string): string {
  const parsed = parseStagePrompt(firstMessage)
  if (parsed === null || parsed.instructions !== null) return firstMessage
  const blocks = systemPrompt.startsWith(`${STAGE_SYSTEM_PREAMBLE}\n\n`) ? systemPrompt.slice(STAGE_SYSTEM_PREAMBLE.length + 2) : systemPrompt
  return `${firstMessage}\n\n${blocks}`
}

export interface ParsedStagePrompt {
  readonly stage: StageAgent | 'refresh'
  readonly kind: PipelineItemKind
  /** The matched key text, as the dispatch header wrote it. */
  readonly key: string
  readonly number: number
  readonly instructions: string | null
  readonly source: string | null
}

const STAGE_HEADER = /^(Plan|Implementation|Review|Revision) stage for (issue|pull request) ((?:#|[A-Za-z][A-Za-z0-9]*-)(\d+))\./
const REFRESH_HEADER = /^Refresh stage for pull request ((?:#|[A-Za-z][A-Za-z0-9]*-)(\d+))\./
const INSTRUCTIONS_OPEN = /^<port-stage-instructions source="([^"\n]*)">\n/m

const STAGE_BY_NAME: Readonly<Record<string, StageAgent>> = { Plan: 'plan', Implementation: 'impl', Review: 'review', Revision: 'revise' }

/** `null` for any text that does not open with a dispatch header; a missing or unclosed instructions block reads to the end of the text. */
export function parseStagePrompt(text: string): ParsedStagePrompt | null {
  const refresh = REFRESH_HEADER.exec(text)
  const staged = STAGE_HEADER.exec(text)
  const header = refresh ?? staged
  if (header === null) return null
  const stage = refresh !== null ? 'refresh' : STAGE_BY_NAME[staged?.[1] ?? '']
  if (stage === undefined) return null
  const kind: PipelineItemKind = refresh !== null || staged?.[2] === 'pull request' ? 'pull-request' : 'issue'
  const key = (refresh !== null ? refresh[1] : staged?.[3]) ?? ''
  const number = Number(refresh !== null ? refresh[2] : staged?.[4])

  const open = INSTRUCTIONS_OPEN.exec(text)
  if (open === null) return { stage, kind, key, number, instructions: null, source: null }
  const rest = text.slice(open.index + open[0].length)
  const close = rest.lastIndexOf(`\n${INSTRUCTIONS_CLOSE}`)
  return { stage, kind, key, number, instructions: close === -1 ? rest : rest.slice(0, close), source: open[1] ?? null }
}
