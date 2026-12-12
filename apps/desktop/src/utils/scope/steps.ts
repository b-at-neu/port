// The scope flow's reading and build steps: the inputs the agent sends, the result each card tool returns, and the build section an approved proposal adds to the epic. Pure and shared by both processes.
import { z } from 'zod'

const line = (max: number): z.ZodString => z.string().min(1).max(max)

const readingObject = z.object({
  idea: line(1_200),
  purpose: line(600),
  affected: line(600),
  touches: z.array(line(300)).min(1).max(20),
  ambiguities: z.array(line(300)).max(20),
})

/** The object's own fields, for the tool declaration. */
export const readingShape = readingObject.shape

export const readingInput = readingObject

export type ReadingInput = z.infer<typeof readingInput>

const component = z.object({ name: line(100), role: line(300) })
const tradeOff = z.object({ choice: line(300), because: line(600) })

const buildObject = z.object({
  major: z.boolean(),
  why: line(300),
  components: z.array(component).max(20).optional(),
  dataFlow: line(4_000).optional(),
  tradeOffs: z.array(tradeOff).max(10).optional(),
})

/** The object's own fields, for the tool declaration; the major rule runs in the flow policy. */
export const buildShape = buildObject.shape

export const buildInput = buildObject.superRefine((value, ctx) => {
  const detail = [value.components, value.dataFlow, value.tradeOffs]
  const present = detail.filter((part) => part !== undefined)
  if (value.major && (present.length !== detail.length || (value.components ?? []).length === 0 || (value.tradeOffs ?? []).length === 0)) {
    ctx.addIssue({ code: 'custom', message: 'A major build needs components, dataFlow and tradeOffs, none empty.' })
  }
  if (!value.major && present.length > 0) ctx.addIssue({ code: 'custom', message: 'A build that is not major carries no components, dataFlow or tradeOffs.' })
})

export type BuildInput = z.infer<typeof buildInput>

export const SCOPE_CARD_TOOLS = { reading: 'confirm_reading', build: 'propose_build', mockups: 'show_mockups', tickets: 'propose_tickets' } as const

const FLOW_PREFIX = 'mcp__port_flow__'

export const SCOPE_CARD_TOOL_NAMES: readonly string[] = Object.values(SCOPE_CARD_TOOLS).map((name) => `${FLOW_PREFIX}${name}`)

export const stepResult = z.object({
  step: z.enum(['reading', 'build', 'mockups', 'tickets']),
  outcome: z.enum(['confirmed', 'approved', 'skipped']),
  note: z.string().nullable(),
  next: z.string(),
})

export type StepResult = z.infer<typeof stepResult>

export function parseStepResult(text: string): StepResult | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = stepResult.safeParse(raw)
  return parsed.success ? parsed.data : null
}

const BUILD_HEADING = /^## Build proposal\b/m
const ANY_HEADING = /^## /m

function buildSection(build: BuildInput): string {
  const parts = ['## Build proposal', '', build.why]
  if (build.components !== undefined) parts.push('', '### Components', '', ...build.components.map((entry) => `- **${entry.name}** — ${entry.role}`))
  if (build.dataFlow !== undefined) parts.push('', '### Data flow', '', build.dataFlow)
  if (build.tradeOffs !== undefined) parts.push('', '### Trade-offs', '', ...build.tradeOffs.map((entry) => `- **${entry.choice}** — ${entry.because}`))
  return parts.join('\n')
}

/** Replaces an existing `## Build proposal` section, up to the next `## ` heading or the end, and otherwise appends one. */
export function withBuildSection(body: string, build: BuildInput): string {
  const section = buildSection(build)
  const start = body.search(BUILD_HEADING)
  if (start === -1) return `${body.trimEnd()}\n\n${section}\n`
  const rest = body.slice(start + 1)
  const next = rest.search(ANY_HEADING)
  const after = next === -1 ? '' : `\n${rest.slice(next)}`
  return `${body.slice(0, start).trimEnd()}\n\n${section}\n${after}`
}
