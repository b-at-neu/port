// Pinned to the bottom while near it, a floating "N new below" button
// otherwise, and rows above 500 reveal in chunks across animation frames.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { Separator } from '@/renderer/components/ui/separator'
import { ConversationItems } from '@/renderer/components/conversation-entry'
import { Markdown } from '@/renderer/components/markdown'
import { editablePrompts, groupEntries, scrollSignature } from '@/renderer/components/conversation-model'
import { groupToolCalls, NO_MARKS, rowMarks } from '@/renderer/components/conversation-groups'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { ROUTE_IDS } from '@/renderer/app/routes'
import type { LiveBlock, SessionHistory } from '@/types/hosting'
import type { PromptEditing } from '@/types/components'
import type { TranscriptEntry } from '@/utils/sessions/transcript'

const NEAR_BOTTOM_PX = 64
const CHUNK_THRESHOLD = 500
const CHUNK_SIZE = 200

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX
}

function LiveRow({ block }: { readonly block: LiveBlock }) {
  if (block.kind === 'thinking') {
    return (
      <Collapsible data-slot="thinking-row">
        <CollapsibleTrigger className="flex h-7 items-center gap-1.5 rounded-md px-1 text-left text-small text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 transition-transform [[data-state=open]_&]:rotate-90" />
          Thinking…
        </CollapsibleTrigger>
        <CollapsibleContent className="px-1 py-1 text-small text-muted-foreground">
          <pre className="wrap-anywhere font-sans whitespace-pre-wrap">{block.text}</pre>
        </CollapsibleContent>
      </Collapsible>
    )
  }
  return (
    <div>
      <span className="mb-1 block text-meta font-medium text-muted-foreground">Claude</span>
      <Markdown source={block.text} />
    </div>
  )
}

function HistorySection({ history, dividerLabel }: { readonly history: SessionHistory; readonly dividerLabel: string }) {
  if (history.kind === 'none') return null
  if (history.kind === 'failed') {
    return <ErrorBanner message={`Couldn't load the earlier conversation: ${history.message}. Open it from History.`} />
  }

  const items = groupToolCalls(groupEntries(history.entries))
  return (
    <div className="flex flex-col gap-3">
      <span className="text-meta font-medium text-muted-foreground">Earlier conversation</span>
      {history.omittedBefore > 0 ? (
        <p className="text-meta text-muted-foreground">
          {history.omittedBefore} earlier entries not shown.{' '}
          <Link
            to={ROUTE_IDS.transcript}
            params={{ sessionId: history.sourceSessionId }}
            search={{ agentId: null, from: 'history', focusIndex: null, title: '', item: null }}
            className="text-primary-text hover:underline"
          >
            Open the full transcript
          </Link>
        </p>
      ) : null}
      <ConversationItems items={items} marks={NO_MARKS} />
      <div data-slot="history-divider" title={history.entries[history.entries.length - 1]?.timestamp ?? ''} className="flex items-center gap-2 text-meta text-muted-foreground">
        <Separator className="flex-1" />
        {dividerLabel}
        <Separator className="flex-1" />
      </div>
    </div>
  )
}

/** A request to scroll to the row holding `uuid`; a new `nonce` repeats it for the same uuid. */
export interface ConversationReveal {
  readonly uuid: string
  readonly nonce: number
}

interface ConversationListProps {
  readonly entries: readonly TranscriptEntry[]
  /** The absolute index `entries[0]` carries — `0` for a transcript read from
   *  the start, `firstIndex` for a session attached mid-window. */
  readonly baseIndex: number
  readonly live: LiveBlock | null
  /** Scrolled to and highlighted once, on the row's own mount — a later prop
   *  change never re-focuses anything. */
  readonly focusIndex: number | null
  /** Scrolls to and rings the row holding the uuid; a uuid outside the current window is a no-op. */
  readonly reveal?: ConversationReveal | null
  /** Whether the session is mid-turn — only then does the last unanswered call read as running. */
  readonly working?: boolean
  /** Bumping this number scrolls to the bottom — the transcript header's own Jump to latest. */
  readonly jumpSignal?: number
  /** Rendered above the live entries — absent (`{ kind: 'none' }`) renders nothing extra. */
  readonly history?: SessionHistory
  /** `'Forked here'` for a fork, `'Resumed here'` otherwise — ignored when `history` is `{ kind: 'none' }`. */
  readonly historyDividerLabel?: string
  /** Offers Edit on the session's own prompts; resolves to an error message, or `null` once the fork opened. Earlier-conversation entries never get it. */
  readonly onEditPrompt?: PromptEditing['onSubmit']
  /** Rendered inside the scroll container after the live block, so it scrolls with the conversation. */
  readonly tail?: ReactNode
  /** The identity of what `tail` shows — read only by the scroll signature, so a new tail counts as new content. */
  readonly tailKey?: string | null
}

export function ConversationList({ entries, baseIndex, live, focusIndex, reveal = null, working = false, jumpSignal, history = { kind: 'none' }, historyDividerLabel = 'Resumed here', onEditPrompt, tail, tailKey = null }: ConversationListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const wasNearBottomRef = useRef(true)
  const hasScrolledOnceRef = useRef(false)
  const revealingRef = useRef(false)
  const signatureRef = useRef('')
  const jumpSignalRef = useRef(jumpSignal)
  const revealNonceRef = useRef(reveal?.nonce)
  const [visibleCount, setVisibleCount] = useState(() => Math.min(entries.length, CHUNK_THRESHOLD))
  const [pendingBelow, setPendingBelow] = useState(0)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)

  const focusUuid = focusIndex === null ? null : (entries[focusIndex - baseIndex]?.uuid ?? null)
  const marks = useMemo(() => rowMarks(entries, working, focusUuid), [entries, working, focusUuid])
  const visibleEntries = useMemo(() => entries.slice(0, visibleCount), [entries, visibleCount])
  const items = useMemo(() => groupToolCalls(groupEntries(visibleEntries)), [visibleEntries])
  const editing = useMemo(() => (onEditPrompt === undefined ? undefined : { editable: editablePrompts(visibleEntries), onSubmit: onEditPrompt }), [visibleEntries, onEditPrompt])

  function revealRow(node: HTMLDivElement, target: ConversationReveal): boolean {
    const index = entries.findIndex((entry) => entry.uuid === target.uuid)
    if (index === -1) {
      revealNonceRef.current = target.nonce
      return true
    }
    if (index >= visibleCount) {
      setVisibleCount(entries.length)
      return false
    }
    const item = items.find((candidate) => (candidate.kind === 'entry' ? candidate.node.entry.uuid === target.uuid : candidate.memberUuids.includes(target.uuid)))
    const key = item === undefined ? null : item.kind === 'entry' ? item.node.entry.uuid : item.key
    if (key === null) return false
    revealNonceRef.current = target.nonce
    wasNearBottomRef.current = false
    node.querySelector(`[data-item-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' })
    setRevealedKey(key)
    return true
  }

  function handleScroll(): void {
    const el = containerRef.current
    if (el === null) return
    wasNearBottomRef.current = isNearBottom(el)
    if (wasNearBottomRef.current && pendingBelow > 0) setPendingBelow(0)
  }

  function jumpToLatest(): void {
    const el = containerRef.current
    if (el !== null) el.scrollTop = el.scrollHeight
    setPendingBelow(0)
  }

  // A fresh function identity every render, so React re-invokes it on every commit.
  function containerRefCallback(node: HTMLDivElement | null): void {
    containerRef.current = node
    if (node === null) return

    if (jumpSignal !== undefined && jumpSignal !== jumpSignalRef.current) {
      jumpSignalRef.current = jumpSignal
      jumpToLatest()
    }

    if (!hasScrolledOnceRef.current) {
      hasScrolledOnceRef.current = true
      if (focusIndex === null) node.scrollTop = node.scrollHeight
      signatureRef.current = scrollSignature(entries.length, live, tailKey)
      return
    }

    if (reveal !== null && reveal.nonce !== revealNonceRef.current && !revealRow(node, reveal)) return

    if (visibleCount < entries.length) {
      if (entries.length - visibleCount <= CHUNK_SIZE) {
        setVisibleCount(entries.length)
      } else if (!revealingRef.current) {
        revealingRef.current = true
        requestAnimationFrame(() => {
          revealingRef.current = false
          setVisibleCount((count) => Math.min(entries.length, count + CHUNK_SIZE))
        })
      }
      return
    }

    const signature = scrollSignature(entries.length, live, tailKey)
    if (signature === signatureRef.current) return
    signatureRef.current = signature

    if (wasNearBottomRef.current) {
      node.scrollTop = node.scrollHeight
      if (pendingBelow > 0) setPendingBelow(0)
    } else {
      setPendingBelow((count) => count + 1)
    }
  }

  function focusRowRef(node: HTMLDivElement | null): void {
    if (node === null || hasScrolledOnceRef.current) return
    hasScrolledOnceRef.current = true
    node.scrollIntoView({ block: 'center' })
    signatureRef.current = scrollSignature(entries.length, live, tailKey)
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={containerRefCallback} onScroll={handleScroll} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto wrap-anywhere">
        <HistorySection history={history} dividerLabel={historyDividerLabel} />
        {items.map((item) => {
          const key = item.kind === 'entry' ? item.node.entry.uuid : item.key
          const isFocus = focusUuid !== null && (item.kind === 'entry' ? item.node.entry.uuid === focusUuid : item.memberUuids.includes(focusUuid))
          const isRevealed = revealedKey === key
          return (
            <div
              key={key}
              ref={isFocus ? focusRowRef : undefined}
              data-item-key={key}
              data-revealed={isRevealed ? 'true' : undefined}
              className={isFocus || isRevealed ? 'rounded-md ring-2 ring-ring' : undefined}
            >
              <ConversationItems items={[item]} marks={marks} editing={editing} />
            </div>
          )
        })}
        {live !== null ? <LiveRow block={live} /> : null}
        {tail}
      </div>
      {pendingBelow > 0 ? (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-card px-3 py-1 text-small shadow-sm hover:bg-accent"
        >
          {pendingBelow} new below <ChevronDown aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}
