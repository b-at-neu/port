// The in-process MCP server that lets a flow session search the repository's tickets and read one, on either tracker. Read-only, and bounded so a broad search cannot flood the context.
import { z } from 'zod'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import type { BacklogLinkList, BacklogParentRead } from '@/types/backlog'
import type { GitHubRepoRef } from '@/types/github'
import type { Tracker } from '@/types/tracker'
import type { TicketCommentsRead, TicketSearchState } from '@/types/ticket-read'
import type { DisplayVocabulary } from '@/utils/labels/display'
import { takenUpReason } from '@/utils/pipeline/taken-up'
import { parseTicketKey, ticketKey } from '@/utils/tickets/key'

export const TRACKER_READ_MCP_SERVER = 'port_tracker_read'
export const SEARCH_TICKETS_TOOL = 'mcp__port_tracker_read__search_tickets'
export const READ_TICKET_TOOL = 'mcp__port_tracker_read__read_ticket'

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 25
const BODY_LIMIT = 4_000
const COMMENT_LIMIT = 1_000
const COMMENT_COUNT = 10
const LINK_COUNT = 25

export const searchShape = {
  query: z.string().min(1).max(200).describe('The phrase to search for, in titles, bodies and comments.'),
  state: z.enum(['open', 'closed', 'all']).optional().describe('Which tickets to search; defaults to all.'),
  limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`How many results to return, at most ${String(MAX_LIMIT)}; defaults to ${String(DEFAULT_LIMIT)}.`),
}

export const readShape = {
  key: z.string().min(1).describe('The ticket key, e.g. #12 or ENG-12, or its bare number.'),
}

export interface SearchInput {
  readonly query: string
  readonly state?: TicketSearchState | undefined
  readonly limit?: number | undefined
}

export interface ReadInput {
  readonly key: string
}

export interface TrackerReadParams {
  readonly tracker: Pick<Tracker, 'searchTickets' | 'readTicketContext'>
  readonly repo: GitHubRepoRef
  readonly prefix: string
  readonly vocabulary: DisplayVocabulary
  /** Whether port holds a pipeline record for the ticket number. */
  readonly isTracked: (number: number) => boolean
}

interface LinkView {
  readonly key: string
  readonly title: string
  readonly state: string
}

type Unavailable = { readonly unavailable: string }

const json = (value: unknown, isError = false): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], ...(isError ? { isError: true } : {}) })
const failure = (kind: string, message: string): ToolResult => ({ content: [{ type: 'text', text: `${kind}: ${message}` }], isError: true })
const cut = (text: string, limit: number): string => (text.length > limit ? text.slice(0, limit) : text)

export function trackerReadTools(params: TrackerReadParams): { readonly search: (input: SearchInput) => Promise<ToolResult>; readonly read: (input: ReadInput) => Promise<ToolResult> } {
  const { tracker, repo, prefix, vocabulary, isTracked } = params
  const linkOf = (link: { readonly number: number; readonly title: string; readonly state: string }): LinkView => ({ key: ticketKey(prefix, link.number), title: link.title, state: link.state })

  function listOf(name: string, read: BacklogLinkList, notes: string[]): readonly LinkView[] | Unavailable {
    if (!read.ok) return { unavailable: read.reason }
    if (read.total > LINK_COUNT) notes.push(`${name}: ${String(read.total)} links, showing ${String(Math.min(read.items.length, LINK_COUNT))}`)
    else if (read.total > read.items.length) notes.push(`${name}: ${String(read.total)} links, showing ${String(read.items.length)}`)
    return read.items.slice(0, LINK_COUNT).map(linkOf)
  }

  function parentOf(read: BacklogParentRead): LinkView | null | Unavailable {
    if (!read.ok) return { unavailable: read.reason }
    return read.parent === null ? null : linkOf(read.parent)
  }

  function commentsOf(read: TicketCommentsRead, notes: string[]) {
    if (!read.ok) return { unavailable: read.reason }
    const shown = read.items.slice(-COMMENT_COUNT)
    if (read.total > shown.length) notes.push(`comments: ${String(read.total)} in all, showing the last ${String(shown.length)}`)
    return shown.map((comment) => {
      if (comment.body.length > COMMENT_LIMIT) notes.push(`a comment by ${comment.author ?? 'unknown'}: ${String(comment.body.length)} characters, showing ${String(COMMENT_LIMIT)}`)
      return { author: comment.author, createdAt: comment.createdAt, body: cut(comment.body, COMMENT_LIMIT) }
    })
  }

  return {
    async search(input) {
      const first = input.limit ?? DEFAULT_LIMIT
      const read = await tracker.searchTickets({ repo, query: input.query, state: input.state ?? 'all', first })
      if (!read.ok) return failure(read.kind, read.message)
      const results = read.hits.slice(0, first).map((hit) => ({
        key: ticketKey(prefix, hit.number),
        title: hit.title,
        state: hit.state,
        labels: hit.labels,
        takenUp: takenUpReason({ labels: hit.labels, vocabulary, tracked: isTracked(hit.number) }),
      }))
      return json({ total: read.total, results, ...(read.total > results.length ? { truncated: `showing ${String(results.length)} of ${String(read.total)} matches` } : {}) })
    },

    async read(input) {
      const number = parseTicketKey(prefix, input.key)
      if (number === null) return failure('invalid-key', `"${input.key}" is not a ticket key; use the form ${ticketKey(prefix, 'N')}`)
      const read = await tracker.readTicketContext({ repo, number })
      if (!read.ok) return failure(read.kind, read.message)
      const { ticket } = read
      const notes: string[] = []
      if (ticket.body.length > BODY_LIMIT) notes.push(`body: ${String(ticket.body.length)} characters, showing ${String(BODY_LIMIT)}`)
      return json({
        key: ticketKey(prefix, ticket.number),
        title: ticket.title,
        url: ticket.url,
        state: ticket.state,
        labels: ticket.labels,
        takenUp: takenUpReason({ labels: ticket.labels, vocabulary, tracked: isTracked(ticket.number) }),
        body: cut(ticket.body, BODY_LIMIT),
        comments: commentsOf(ticket.comments, notes),
        parent: parentOf(ticket.parent),
        children: listOf('children', ticket.children, notes),
        blockedBy: listOf('blockedBy', ticket.blockedBy, notes),
        blocking: listOf('blocking', ticket.blocking, notes),
        ...(notes.length > 0 ? { truncated: notes } : {}),
      })
    },
  }
}

export function createTrackerReadServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, params: TrackerReadParams): McpSdkServerConfigWithInstance {
  const handlers = trackerReadTools(params)
  const tools = [
    sdk.tool(
      'search_tickets',
      "Searches this repository's tickets, open and closed, by keyword. Each result carries its key, title, state, labels and takenUp: why port has taken the ticket up (port-marker, pipeline-label or pipeline-record), or null when it has not.",
      searchShape,
      async (args) => handlers.search(args),
    ),
    sdk.tool(
      'read_ticket',
      "Reads one ticket in any state: body, newest comments, parent, children, blockedBy and blocking. A list that could not be read is { unavailable: reason }, never an empty list; truncated names every cut.",
      readShape,
      async (args) => handlers.read(args),
    ),
  ]
  return sdk.createSdkMcpServer({ name: TRACKER_READ_MCP_SERVER, tools })
}
