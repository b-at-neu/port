// stack-approvals.json's only writer. A file this build cannot read for an I/O reason is never overwritten; a malformed or newer-version one starts empty and is replaced. Every failure reads as "not approved", so nothing stacks unasked.
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { Platform } from '@/main/platform'
import type { StackApprovals } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { STACK_APPROVALS_VERSION, emptyStackApprovals, stackApprovalsFileSchema } from '@/utils/pipeline/stack-approvals'
import type { StackApprovalsFile } from '@/utils/pipeline/stack-approvals'

export const STACK_APPROVALS_FILE = 'stack-approvals.json'

export function createStackApprovals(ctx: Pick<Platform, 'fs' | 'paths'>): StackApprovals {
  const path = pathOps.join(ctx.paths.userData, STACK_APPROVALS_FILE)
  const store = createJsonStore({
    file: path,
    version: STACK_APPROVALS_VERSION,
    schema: stackApprovalsFileSchema,
    initial: emptyStackApprovals(),
    unreadable: 'reset',
    fs: { readJson: ctx.fs.readJson, writeJsonAtomic: ctx.fs.writeJsonAtomic },
  })
  let file: StackApprovalsFile = emptyStackApprovals()
  let writable = true

  async function load(): Promise<void> {
    await store.load()
    const status = store.status()
    if (status.kind === 'unreadable') {
      if (status.reason === 'io') {
        writable = false
        console.error(`[stack-approvals] could not read ${path}: ${status.message} — leaving it untouched this launch`)
      } else {
        console.error(`[stack-approvals] ${path} is malformed or was written by a newer version of Port — starting over`)
      }
    }
    file = store.value()
  }

  const ready = load()

  /** Rewrites one repository's approvals; `change` returns `null` when there is nothing to write. */
  async function update(repoId: RepoId, change: (current: Readonly<Record<string, number>>) => Record<string, number> | null): Promise<void> {
    await ready
    const next = change(file.repositories[repoId] ?? {})
    if (next === null) return
    file = { ...file, repositories: { ...file.repositories, [repoId]: next } }
    if (!writable) return
    const result = await store.write(file)
    if (!result.ok) console.error(`[stack-approvals] could not write ${path}: ${result.message}`)
  }

  function without(current: Readonly<Record<string, number>>, drop: (number: number) => boolean): Record<string, number> | null {
    const entries = Object.entries(current)
    const kept = entries.filter(([number]) => !drop(Number(number)))
    return kept.length === entries.length ? null : Object.fromEntries(kept)
  }

  return {
    ready,
    get: (repoId, number) => file.repositories[repoId]?.[String(number)],
    approve: (repoId, number, base) => update(repoId, (current) => ({ ...current, [String(number)]: base })),
    clear: (repoId, number) => update(repoId, (current) => without(current, (n) => n === number)),
    prune: (repoId, keep) => update(repoId, (current) => without(current, (n) => !keep.has(n))),
  }
}
