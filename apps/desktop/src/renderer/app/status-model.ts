// The sidebar footer's one status dot — the worst tone across the popover's own lines, so the dot and its explanation agree. Read-only.
import { connectionText } from '@/renderer/app/connections-model'
import { TONE_RANK } from '@/renderer/app/freshness-model'
import type { ConnectionLine } from '@/types/settings'

type FooterStatusKind = ConnectionLine['tone']

interface FooterStatus {
  readonly status: FooterStatusKind
  readonly tooltip: string
}

/** A signal that is absent is an `idle` line, never a passing one, so green needs every line green. */
export function footerStatus(lines: readonly ConnectionLine[]): FooterStatus {
  let status: FooterStatusKind = 'success'
  for (const line of lines) {
    if (TONE_RANK[line.tone] > TONE_RANK[status]) status = line.tone
  }
  if (status === 'success') return { status, tooltip: 'Claude Code, gh and every integration are up to date' }
  return { status, tooltip: lines.filter((line) => line.tone === status).map(connectionText).join(' · ') }
}
