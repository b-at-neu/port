// Pure timing model for a ticket's session links — an unknown value is null, never zero.
import type { TicketSessionLink } from '@/types/board'

export interface SessionTiming {
  readonly durationMs: number | null
  readonly lastActiveAt: string | null
  readonly live: boolean
}

export interface TicketTotals {
  readonly runTimeMs: number | null
  readonly costUsd: number | null
  readonly sessions: number
}

interface Interval {
  readonly start: number
  readonly end: number
}

function intervalOf(link: TicketSessionLink, now: Date): Interval | null {
  if (link.state !== 'live' && link.state !== 'ended') return null
  const start = Date.parse(link.at)
  const end = link.state === 'live' ? now.getTime() : link.endedAt === null ? Number.NaN : Date.parse(link.endedAt)
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null
  return { start, end }
}

export function sessionTiming(link: TicketSessionLink, now: Date): SessionTiming {
  const interval = intervalOf(link, now)
  return { durationMs: interval === null ? null : interval.end - interval.start, lastActiveAt: link.lastActiveAt, live: link.state === 'live' }
}

function unionMs(intervals: readonly Interval[]): number {
  const sorted = [...intervals].sort((a, b) => a.start - b.start)
  let total = 0
  let current: Interval | null = null
  for (const interval of sorted) {
    if (current === null || interval.start > current.end) {
      if (current !== null) total += current.end - current.start
      current = interval
    } else if (interval.end > current.end) {
      current = { start: current.start, end: interval.end }
    }
  }
  return current === null ? total : total + current.end - current.start
}

/** Run time is wall-clock time with any session running, so overlapping sessions count once. */
export function ticketTotals(links: readonly TicketSessionLink[], now: Date): TicketTotals {
  const intervals: Interval[] = []
  let costUsd: number | null = null
  for (const link of links) {
    const interval = intervalOf(link, now)
    if (interval !== null) intervals.push(interval)
    if (link.costUsd !== null) costUsd = (costUsd ?? 0) + link.costUsd
  }
  return { runTimeMs: intervals.length === 0 ? null : unionMs(intervals), costUsd, sessions: links.length }
}
