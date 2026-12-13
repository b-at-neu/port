import type { FlowLaunch } from '@/types/flow'
import type { SessionStartMode } from '@/types/hosting'
import { withStageInstructions } from '@/utils/stage/prompt'

const RECORD_OPEN = '<port-flow-instructions '
const RECORD_CLOSE = '</port-flow-instructions>'
const RECORD_FIND = /\n\n<port-flow-instructions label="([^"\n]*)">\n/

export function composeFlowPromptRecord(label: string, prompt: string): string {
  return `${RECORD_OPEN}label="${label.replaceAll('"', "'")}">\n${prompt}\n${RECORD_CLOSE}`
}

/** The record a flow session saves when it starts fresh; `null` for a flow that does not show its prompt and for any other start. */
export function flowPromptOf(flow: FlowLaunch | null | undefined, mode: SessionStartMode): string | null {
  if (flow?.showsPrompt !== true || mode.kind !== 'fresh') return null
  return composeFlowPromptRecord(flow.tag.label, flow.definition.prompt)
}

/** A flow record is appended to the first message as it is; a stage prompt goes through the stage rule. */
export function withSavedPrompt(firstMessage: string, saved: string): string {
  return saved.startsWith(RECORD_OPEN) ? `${firstMessage}\n\n${saved}` : withStageInstructions(firstMessage, saved)
}

export interface ParsedFlowPrompt {
  readonly label: string
  readonly message: string
  readonly instructions: string
}

/** `null` for text without a flow record; an unclosed record reads to the end of the text. */
export function parseFlowPrompt(text: string): ParsedFlowPrompt | null {
  const open = RECORD_FIND.exec(text)
  if (open === null) return null
  const rest = text.slice(open.index + open[0].length)
  const close = rest.lastIndexOf(`\n${RECORD_CLOSE}`)
  return { label: open[1] ?? '', message: text.slice(0, open.index), instructions: close === -1 ? rest : rest.slice(0, close) }
}
