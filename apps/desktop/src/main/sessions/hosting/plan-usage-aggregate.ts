import type { PlanUsage } from '@/types/hosting'

/** Returns the best reading: newest window wins, then highest percent; holds the figure until its window resets. */
export function pickPlanUsage(readings: readonly (PlanUsage | null)[], held: PlanUsage | null, now: Date): PlanUsage | null {
  const keptHeld = held !== null && (held.fiveHour.resetsAt === null || new Date(held.fiveHour.resetsAt).getTime() > now.getTime()) ? held : null
  const candidates: PlanUsage[] = []
  if (keptHeld !== null) candidates.push(keptHeld)
  for (const r of readings) {
    if (r !== null) candidates.push(r)
  }
  if (candidates.length === 0) return null

  const dated = candidates.filter((c) => c.fiveHour.resetsAt !== null)
  if (dated.length > 0) {
    let latestMs = -Infinity
    for (const c of dated) {
      const ms = new Date(c.fiveHour.resetsAt!).getTime()
      if (ms > latestMs) latestMs = ms
    }
    const inWindow = candidates.filter((c) => c.fiveHour.resetsAt !== null && new Date(c.fiveHour.resetsAt).getTime() === latestMs)
    if (inWindow.length === 0) {
      return candidates.reduce((best, c) => (c.fiveHour.percent > best.fiveHour.percent ? c : best), candidates[0]!)
    }
    return inWindow.reduce((best, c) => (c.fiveHour.percent > best.fiveHour.percent ? c : best), inWindow[0]!)
  }

  return candidates.reduce((best, c) => (c.fiveHour.percent > best.fiveHour.percent ? c : best), candidates[0]!)
}
