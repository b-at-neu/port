// The Board pane's Sessions section: a heading, a summary strip, then every session the ticket ran in start order.
import type { TicketSessionLink } from '@/types/board'
import { ticketTotals } from '@/renderer/pipeline/session-timing'
import { NO_SESSIONS, PAST_SESSIONS_UNREADABLE, SESSIONS_HEADING, sessionTotalsLine } from '@/renderer/pipeline/copy'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SessionLinkRow } from '@/renderer/components/session-link-row'
import { Skeleton } from '@/renderer/components/ui/skeleton'

interface SessionListProps {
  readonly links: readonly TicketSessionLink[]
  readonly now: Date
  readonly loading: boolean
  readonly error: boolean
  readonly onOpen: (link: TicketSessionLink) => void
}

export function SessionList({ links, now, loading, error, onOpen }: SessionListProps) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-meta font-medium text-muted-foreground">{SESSIONS_HEADING}</h3>
      {links.length > 0 ? <p className="text-meta text-muted-foreground tabular-nums">{sessionTotalsLine(ticketTotals(links, now))}</p> : null}
      {links.length > 0 ? (
        <ul className="flex flex-col gap-0.5">
          {links.map((link) => (
            <li key={link.key}>
              <SessionLinkRow link={link} now={now} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      ) : null}
      {loading ? (
        <div className="flex flex-col gap-0.5">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : null}
      {error ? <ErrorBanner message={PAST_SESSIONS_UNREADABLE} /> : null}
      {!loading && !error && links.length === 0 ? <p className="text-small text-muted-foreground">{NO_SESSIONS}</p> : null}
    </section>
  )
}
