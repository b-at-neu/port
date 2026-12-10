// The per-checkout `.port/` folder, and the one-time move out of the old `.agents/` folder. Mirrors plugins/port/hooks/lib/port-dir.mjs.
import type { Platform } from '@/main/platform'
import { pathOps } from '@/main/platform/paths'

const MOVED_FILES = ['cockpit.json', 'denials.log'] as const
const LEFTOVER = /^desktop-events.*\.jsonl$/

const settled = new Map<string, Promise<void>>()

/** Moves `.agents/cockpit.json` and `denials.log` into `.port/` where the destination is absent, deletes the leftover
 *  desktop event logs, and removes `.agents/` once empty. Idempotent and memoized per base root; any failure is swallowed,
 *  so readers see `.port/` as it stands. */
export function ensurePortDir(ctx: Pick<Platform, 'fs'>, baseRoot: string): Promise<void> {
  const known = settled.get(baseRoot)
  if (known) return known
  const run = movePortDir(ctx, baseRoot).catch(() => undefined)
  settled.set(baseRoot, run)
  return run
}

async function movePortDir(ctx: Pick<Platform, 'fs'>, baseRoot: string): Promise<void> {
  const oldDir = pathOps.join(baseRoot, '.agents')
  const newDir = pathOps.join(baseRoot, '.port')
  const listing = await ctx.fs.list(oldDir)
  if (!listing.ok) return

  for (const name of MOVED_FILES) {
    const from = pathOps.join(oldDir, name)
    const to = pathOps.join(newDir, name)
    if (!(await ctx.fs.exists(from)) || (await ctx.fs.exists(to))) continue
    await ctx.fs.ensureDir(newDir)
    await ctx.fs.rename(from, to)
  }

  for (const entry of listing.value) {
    if (entry.kind === 'file' && LEFTOVER.test(entry.name)) await ctx.fs.remove(pathOps.join(oldDir, entry.name))
  }

  const remaining = await ctx.fs.list(oldDir)
  if (remaining.ok && remaining.value.length === 0) await ctx.fs.removeDirectory(oldDir)
}
