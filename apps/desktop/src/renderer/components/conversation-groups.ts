// Pure grouping of one conversation level into rows (DESIGN §3 Conversation), plus the marks that single rows out.
import type { TranscriptEntry } from '@/utils/sessions/transcript'
import type { ConversationItem, GroupedNode, RowMarks, ToolGroupKind } from '@/types/components'

export const GROUP_GAP_MS = 30_000
export const NO_MARKS: RowMarks = { runningUuid: null, newestEditUuid: null, focusUuid: null }

const NEVER_GROUPED = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'Task', 'Agent'])
const SHOWN_LABELS = 2

type ToolCallEntry = Extract<TranscriptEntry, { type: 'tool-call' }>

function kindOfName(name: string): ToolGroupKind {
  switch (name) {
    case 'Read':
      return 'read'
    case 'Grep':
    case 'Glob':
      return 'search'
    case 'Bash':
      return 'command'
    case 'WebFetch':
    case 'WebSearch':
      return 'web'
    default:
      return `tool:${name}`
  }
}

/** A call joins a group only once it finished cleanly; a running, failed or nesting call always stands alone. */
export function groupKind(entry: TranscriptEntry): ToolGroupKind | null {
  if (entry.type !== 'tool-call') return null
  if (NEVER_GROUPED.has(entry.name) || entry.diff !== null) return null
  if (entry.result === null || entry.result.isError) return null
  if (entry.detail?.kind === 'bash' && (entry.detail.interrupted || (entry.detail.exitCode !== null && entry.detail.exitCode !== 0))) return null
  return kindOfName(entry.name)
}

interface OpenRun {
  readonly kind: ToolGroupKind
  readonly nodes: GroupedNode[]
  calls: number
  lastMs: number
}

function isQuiet(entry: TranscriptEntry): boolean {
  return entry.type === 'thinking' || entry.type === 'meta'
}

function closeRun(run: OpenRun): ConversationItem {
  const first = run.nodes[0]
  if (run.calls === 1 && first !== undefined) return { kind: 'entry', node: first }
  return { kind: 'tool-group', key: first?.entry.uuid ?? '', groupKind: run.kind, nodes: run.nodes, callCount: run.calls, memberUuids: run.nodes.map((node) => node.entry.uuid) }
}

/** Consecutive same-kind calls within `GROUP_GAP_MS` of each other fold into one item; thinking and meta between two members ride along inside it. */
export function groupToolCalls(nodes: readonly GroupedNode[]): readonly ConversationItem[] {
  const items: ConversationItem[] = []
  let run: OpenRun | null = null
  let pending: GroupedNode[] = []

  function flush(): void {
    if (run !== null) items.push(closeRun(run))
    for (const node of pending) items.push({ kind: 'entry', node })
    run = null
    pending = []
  }

  for (const node of nodes) {
    if (run !== null && isQuiet(node.entry)) {
      pending.push(node)
      continue
    }
    const kind = node.entry.type === 'tool-call' && node.children.length === 0 ? groupKind(node.entry) : null
    const ms = Date.parse(node.entry.timestamp)
    if (run !== null && kind === run.kind && ms - run.lastMs <= GROUP_GAP_MS) {
      run.nodes.push(...pending, node)
      run.calls += 1
      run.lastMs = ms
      pending = []
      continue
    }
    flush()
    if (kind === null) items.push({ kind: 'entry', node })
    else run = { kind, nodes: [node], calls: 1, lastMs: ms }
  }
  flush()
  return items
}

/** Running: the last unanswered call while the session works. Newest edit: the last call carrying a diff. Neither is ever set for a transcript or history. */
export function rowMarks(entries: readonly TranscriptEntry[], working: boolean, focusUuid: string | null): RowMarks {
  let runningUuid: string | null = null
  let newestEditUuid: string | null = null
  for (const entry of entries) {
    if (entry.type !== 'tool-call') continue
    if (entry.result === null) runningUuid = entry.uuid
    if (entry.diff !== null) newestEditUuid = entry.uuid
  }
  return { runningUuid: working ? runningUuid : null, newestEditUuid, focusUuid }
}

function pathSegments(headline: string): readonly string[] {
  return headline.split(/[\\/]/).filter((part) => part !== '')
}

function suffix(segments: readonly string[], depth: number): string {
  return segments.slice(-depth).join('/')
}

/** The shortest trailing path of each distinct path that no other path in the list shares. */
function readLabels(headlines: readonly string[]): readonly string[] {
  const paths = [...new Set(headlines)].map((headline) => ({ headline, segments: pathSegments(headline) }))
  return paths.map(({ headline, segments }) => {
    for (let depth = 1; depth < segments.length; depth++) {
      const label = suffix(segments, depth)
      const clash = paths.some((other) => other.headline !== headline && suffix(other.segments, depth) === label)
      if (!clash) return label
    }
    return headline
  })
}

export function groupMemberLabels(group: Extract<ConversationItem, { kind: 'tool-group' }>): { readonly shown: readonly string[]; readonly rest: number } {
  const calls = group.nodes.map((node) => node.entry).filter((entry): entry is ToolCallEntry => entry.type === 'tool-call')
  const headlines = calls.map((entry) => entry.headline)
  const labels = group.groupKind === 'read' ? readLabels(headlines) : headlines
  return { shown: labels.slice(0, SHOWN_LABELS), rest: Math.max(0, labels.length - SHOWN_LABELS) }
}
