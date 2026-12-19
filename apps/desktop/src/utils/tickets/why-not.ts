// The operator-facing reason a ticket create did not land.
import type { TicketWriteResult } from '@/types/ticket-writes'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'

export function whyNot(result: Exclude<TicketWriteResult, { ok: true }>): string {
  if (result.kind === 'may-exist') return `${result.message} It may already exist; check the tracker before filing it again.`
  if (result.kind === 'invalid' || result.kind === 'failed' || result.kind === 'ownership-unreadable') return result.message
  if (result.kind === 'owned-by-terminal') return TERMINAL_OWNS_COPY
  return `the tracker refused it (${result.kind})`
}
