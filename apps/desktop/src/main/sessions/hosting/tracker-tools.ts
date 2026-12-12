// The in-process MCP server that lets a flow session write tickets: create, link a child under a parent, mark one blocked by another, and update. One tracker call per tool call, never retried.
import { z } from 'zod'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import type { TakenUpRefusal, TicketWriteResult, TicketWriteTarget } from '@/types/ticket-writes'
import type { Tracker } from '@/types/tracker'
import { parseTicketKey, ticketKey } from '@/utils/tickets/key'

export const TRACKER_WRITE_SERVER = 'port_tracker_write'
export const TRACKER_WRITE_TOOLS = [
  'mcp__port_tracker_write__create_ticket',
  'mcp__port_tracker_write__link_parent',
  'mcp__port_tracker_write__add_blocked_by',
  'mcp__port_tracker_write__update_ticket',
] as const

const TITLE_MAX = 256
const BODY_MAX = 65_536

const keyField = (what: string) => z.string().min(1).describe(`${what}: a ticket key such as #12 or ENG-12, or its bare number.`)
const titleField = z.string().min(1).max(TITLE_MAX)
const bodyField = z.string().max(BODY_MAX)

export const createShape = {
  title: titleField.describe('The new ticket\'s title.'),
  body: bodyField.describe('The new ticket\'s body, markdown.'),
}
export const linkShape = { parent: keyField('The parent ticket'), child: keyField('The child ticket') }
export const blockShape = { blocked: keyField('The ticket that is blocked'), by: keyField('The ticket that blocks it') }
export const updateShape = {
  key: keyField('The ticket to update'),
  title: titleField.optional().describe('A new title; leave out to keep it.'),
  body: bodyField.optional().describe('A new body, replacing the whole old one; leave out to keep it.'),
}

export interface TrackerWriteParams {
  readonly tracker: Pick<Tracker, 'createTicket' | 'linkParent' | 'addBlockedBy' | 'updateTicket'>
  readonly target: TicketWriteTarget
  readonly ticketPrefix: string
}

export interface CreateInput {
  readonly title: string
  readonly body: string
}

export interface LinkInput {
  readonly parent: string
  readonly child: string
}

export interface BlockInput {
  readonly blocked: string
  readonly by: string
}

export interface UpdateInput {
  readonly key: string
  readonly title?: string | undefined
  readonly body?: string | undefined
}

const NO_RETRY = 'This tool does not retry.'

const json = (value: unknown, isError: boolean): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError: true } : {}) })

function failure(kind: string, message: string): ToolResult {
  return json({ ok: false, kind, message: `${message} ${NO_RETRY}` }, true)
}

function refusalText(reason: TakenUpRefusal): string {
  switch (reason.kind) {
    case 'port-marker':
      return `port marker ${reason.label}`
    case 'pipeline-label':
      return `label ${reason.label}`
    case 'pipeline-record':
      return 'pipeline record'
    case 'unverifiable':
      return `could not confirm it is free: ${reason.message}`
  }
}

export function trackerWriteTools(params: TrackerWriteParams) {
  const { tracker, target, ticketPrefix } = params
  const keyOf = (number: number): string => ticketKey(ticketPrefix, number)

  function render(result: TicketWriteResult, subject: number | null): ToolResult {
    if (result.ok) return json({ ok: true, key: keyOf(result.number), url: result.url }, false)
    switch (result.kind) {
      case 'taken-up':
        return failure('taken-up', `${subject === null ? 'The ticket' : keyOf(subject)} is already taken up by port (${refusalText(result.reason)}). Don't edit it; ask the operator.`)
      case 'may-exist':
        return failure('may-exist', 'The ticket may have been created. Do not call create_ticket again for it; ask the operator to check the tracker.')
      case 'not-found':
        return failure('not-found', `No issue ${keyOf(result.number)} in this repository.`)
      case 'invalid':
        return failure('invalid', result.message)
      case 'ownership-unreadable':
        return failure('ownership-unreadable', `Couldn't read ${result.path}: ${result.message}`)
      case 'owned-by-terminal':
        return failure('ownership-unreadable', TERMINAL_OWNS_COPY)
      case 'failed':
        return failure('failed', `${result.classification}: ${result.message}`)
    }
  }

  function numberOf(text: string): { readonly number: number } | { readonly bad: ToolResult } {
    const number = parseTicketKey(ticketPrefix, text)
    return number === null ? { bad: failure('invalid', `"${text}" is not a ticket key; use the form ${ticketKey(ticketPrefix, 'N')}.`) } : { number }
  }

  return {
    async create(input: CreateInput): Promise<ToolResult> {
      return render(await tracker.createTicket({ target, title: input.title, body: input.body }), null)
    },

    async link(input: LinkInput): Promise<ToolResult> {
      const parent = numberOf(input.parent)
      const child = numberOf(input.child)
      if ('bad' in parent) return parent.bad
      if ('bad' in child) return child.bad
      return render(await tracker.linkParent({ target, parent: parent.number, child: child.number }), null)
    },

    async block(input: BlockInput): Promise<ToolResult> {
      const blocked = numberOf(input.blocked)
      const by = numberOf(input.by)
      if ('bad' in blocked) return blocked.bad
      if ('bad' in by) return by.bad
      return render(await tracker.addBlockedBy({ target, blocked: blocked.number, by: by.number }), null)
    },

    async update(input: UpdateInput): Promise<ToolResult> {
      const ticket = numberOf(input.key)
      if ('bad' in ticket) return ticket.bad
      if (input.title === undefined && input.body === undefined) return failure('invalid', 'An update needs a title or a body.')
      return render(await tracker.updateTicket({ target, number: ticket.number, title: input.title ?? null, body: input.body ?? null }), ticket.number)
    },
  }
}

export function createTrackerWriteServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, params: TrackerWriteParams): McpSdkServerConfigWithInstance {
  const handlers = trackerWriteTools(params)
  const tools = [
    sdk.tool('create_ticket', 'Creates a ticket and returns its key. If the result says the ticket may exist, do not call this again for it.', createShape, async (args) => handlers.create(args)),
    sdk.tool('link_parent', 'Makes one ticket the child of another. Both must already exist.', linkShape, async (args) => handlers.link(args)),
    sdk.tool('add_blocked_by', 'Records that one ticket is blocked by another. Both must already exist.', blockShape, async (args) => handlers.block(args)),
    sdk.tool('update_ticket', 'Replaces a ticket\'s title and/or whole body. Refused for a ticket port has already taken up.', updateShape, async (args) => handlers.update(args)),
  ]
  return sdk.createSdkMcpServer({ name: TRACKER_WRITE_SERVER, tools })
}
