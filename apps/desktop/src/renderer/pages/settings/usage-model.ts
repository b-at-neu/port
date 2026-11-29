// Pure copy for Settings → Usage & storage. An unreadable value reads `—` or `Couldn't read`, never `0`.
import type { SizeRead } from '@/types/settings'
import { formatCost, formatTokens } from '@/utils/hosting/usage'
import type { UsageTotals } from '@/utils/hosting/usage'
import { formatBytes } from '@/renderer/lib/bytes'
import { formatMonthDay } from '@/renderer/lib/time'

/** `1.2 GB`, `over 1.2 GB` when the walk was cut short, `Couldn't read` on failure. */
export function sizeText(size: SizeRead): string {
  if (!size.ok) return "Couldn't read"
  return size.truncated ? `over ${formatBytes(size.bytes)}` : formatBytes(size.bytes)
}

/** `$1.23 · 450k tokens`, or `—` for a period with no reading. */
export function usageCell(totals: UsageTotals): string {
  if (totals.costUsd === null && totals.totalTokens === null) return '—'
  return `${formatCost(totals.costUsd)} · ${formatTokens(totals.totalTokens)} tokens`
}

export function usageFootnote(since: string | null): string {
  const from = since !== null ? `, from ${formatMonthDay(since)}` : ''
  return `Counts sessions port hosted${from}. Kept for 30 days.`
}
