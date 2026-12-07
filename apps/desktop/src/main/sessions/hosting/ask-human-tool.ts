// The in-process `ask_human` tool: the agent's questions open a pending entry in the session's permission broker and the operator's answers come back as this call's result.
import { z } from 'zod'
import type { SdkModule } from '@/main/platform/sdk'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { AskOutcome } from '@/main/sessions/hosting/permissions'
import { isRecord } from '@/utils/guards'
import type { AskQuestion } from '@/utils/hosting/controls'

export const ASK_HUMAN_TOOL = 'mcp__port__ask_human'

export type AskHuman = (questions: readonly AskQuestion[], signal: AbortSignal | null) => Promise<AskOutcome>

export const askHumanShape = {
  questions: z
    .array(
      z.object({
        question: z.string().min(1).describe('The full question text. Each question needs its own text.'),
        header: z.string().min(1).max(12).describe('A short label for the question, at most 12 characters.'),
        multiSelect: z.boolean().optional().describe('Whether the operator may pick several options.'),
        options: z
          .array(
            z.object({
              label: z.string().min(1).describe('The option text the operator picks.'),
              description: z.string().optional().describe('What choosing this option means.'),
            }),
          )
          .min(2)
          .max(4)
          .describe('Two to four options; the operator can always type another answer.'),
      }),
    )
    .min(1)
    .max(4)
    .describe('One to four questions.'),
}

type AskHumanArgs = { readonly questions: readonly { readonly question: string; readonly header: string; readonly multiSelect?: boolean | undefined; readonly options: readonly { readonly label: string; readonly description?: string | undefined }[] }[] }

function text(value: string, isError: boolean): ToolResult {
  return { content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) }
}

function signalOf(extra: unknown): AbortSignal | null {
  return isRecord(extra) && extra['signal'] instanceof AbortSignal ? extra['signal'] : null
}

export function askHumanHandler(ask: AskHuman): (args: AskHumanArgs, extra: unknown) => Promise<ToolResult> {
  return async (args, extra) => {
    if (new Set(args.questions.map((entry) => entry.question)).size !== args.questions.length) return text('Each question needs its own text.', true)
    const questions: AskQuestion[] = args.questions.map((entry) => ({
      question: entry.question,
      header: entry.header,
      multiSelect: entry.multiSelect ?? false,
      options: entry.options.map((option) => ({ label: option.label, description: option.description ?? null })),
    }))
    const outcome = await ask(questions, signalOf(extra))
    if (outcome.kind === 'denied') return text(`The operator did not answer: ${outcome.message}. Call ask_human again if you still need it.`, true)
    const lines = questions.map((entry) => `- ${entry.question}\n  ${outcome.answers[entry.question] ?? ''}`)
    return text(['The operator answered:', ...lines].join('\n'), false)
  }
}

export function askHumanToolDefinition(sdk: Pick<SdkModule, 'tool'>, ask: AskHuman) {
  return sdk.tool(
    'ask_human',
    'Asks the operator one to four questions and waits for the answers, which come back as this tool\'s result. Use it instead of ending your turn with questions.',
    askHumanShape,
    askHumanHandler(ask),
    { alwaysLoad: true },
  )
}
