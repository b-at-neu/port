// The mockups a scope session draws: the agent's input, the captured set the operator approves, and the `## Mockups` section the created tickets carry. Pure and shared by both processes.
import { z } from 'zod'
import { isRef, type TicketProposal } from '@/utils/scope/proposal'

const MAX_MOCKUPS = 12
const MOCKUPS_HEADING = /^## Mockups\b/m
const ANY_HEADING = /^## /m

const label = z
  .string()
  .min(1)
  .max(60)
  .refine((text) => !/[\]\n\r]/.test(text), 'a label has no "]" or line break')

const mockupInput = z.object({
  label,
  html: z.string().min(1).max(100_000),
  refs: z
    .array(z.string().refine(isRef, 'a ref looks like T1'))
    .max(20),
  scrolls: z.boolean().optional(),
  width: z.number().int().min(320).max(1_600).optional(),
  height: z.number().int().min(240).max(1_600).optional(),
})

const showMockupsObject = z.object({ mockups: z.array(mockupInput).min(1).max(MAX_MOCKUPS) })

/** The object's own fields, for the tool declaration; label uniqueness runs in the flow policy. */
export const showMockupsShape = showMockupsObject.shape

export const showMockupsInput = showMockupsObject.superRefine((value, ctx) => {
  const labels = value.mockups.map((mockup) => mockup.label)
  if (new Set(labels).size !== labels.length) ctx.addIssue({ code: 'custom', message: 'Mockup labels must be unique.' })
})

export type ShowMockupsInput = z.infer<typeof showMockupsInput>

/** One capture: `file` is relative to the run's folder, `image` the PNG as a data URL. */
export interface MockupShot {
  readonly file: string
  readonly image: string
}

/** One captured screen, in both colour schemes. */
export interface MockupEntry {
  readonly label: string
  readonly refs: readonly string[]
  readonly light: MockupShot
  readonly dark: MockupShot
}

export interface MockupSet {
  readonly setId: string
  readonly mockups: readonly MockupEntry[]
}

const approvedShot = z.object({ file: z.string().min(1) })

/** An approved screen without its image data: the files stay in the run's folder, which is all publishing reads. */
export const approvedMockup = z.object({ label: z.string().min(1), refs: z.array(z.string()), light: approvedShot, dark: approvedShot })

export type ApprovedMockup = z.infer<typeof approvedMockup>

export const toApproved = (entry: MockupEntry): ApprovedMockup => ({ label: entry.label, refs: [...entry.refs], light: { file: entry.light.file }, dark: { file: entry.dark.file } })

/** The set replaces any prior mockup of the same label and adds the rest, keeping the prior order. */
export function mergeApproved<T extends { readonly label: string }>(prior: readonly T[], set: { readonly mockups: readonly T[] }): readonly T[] {
  const incoming = new Map(set.mockups.map((entry) => [entry.label, entry]))
  const kept = prior.map((entry) => incoming.get(entry.label) ?? entry)
  const known = new Set(prior.map((entry) => entry.label))
  return [...kept, ...set.mockups.filter((entry) => !known.has(entry.label))]
}

/** Why the proposal can't go to the operator: a ticket names a mockup that was never approved. `null` when every name is known. */
export function mockupLabelRefusal(proposal: TicketProposal, approved: readonly { readonly label: string }[]): string | null {
  const known = new Set(approved.map((entry) => entry.label))
  for (const ticket of proposal.tickets) {
    const unknown = ticket.mockups.find((name) => !known.has(name))
    if (unknown !== undefined) {
      const options = approved.length === 0 ? 'none are approved yet' : `approved: ${approved.map((entry) => entry.label).join(', ')}`
      return `${ticket.ref} names the mockup "${unknown}", which the operator never approved (${options}). Call show_mockups first, or fix the label.`
    }
  }
  return null
}

export interface PublishedMockup {
  readonly label: string
  readonly url: string
  readonly darkUrl: string
}

export function mockupsSection(entries: readonly PublishedMockup[]): string {
  return ['## Mockups', '', ...entries.map((entry) => `**${entry.label}**\n\n![${entry.label}](${entry.url})\n![${entry.label} (dark)](${entry.darkUrl})\n`)].join('\n')
}

/** Replaces an existing `## Mockups` section, up to the next `## ` heading or the end, and otherwise appends one. */
export function withMockupsSection(body: string, entries: readonly PublishedMockup[]): string {
  if (entries.length === 0) return body
  const section = mockupsSection(entries)
  const start = body.search(MOCKUPS_HEADING)
  if (start === -1) return `${body.trimEnd()}\n\n${section}\n`
  const rest = body.slice(start + 1)
  const next = rest.search(ANY_HEADING)
  const after = next === -1 ? '' : `\n${rest.slice(next)}`
  return `${body.slice(0, start).trimEnd()}\n\n${section}\n${after}`
}
