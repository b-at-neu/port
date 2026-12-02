// #99: the cross-session permission queue — pure, no DOM. This file is the
// whole dead-prompt rule: nothing is on screen that the latest snapshot for
// its session does not list. `applySnapshot` replaces that session's
// entries wholesale (an `ended` snapshot, or one with no pending requests,
// clears them), so a request withdrawn by an interrupt, a session end, or
// an SDK-side cancel disappears on the very next `session:status` push.
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { PermissionQueue, QueuedPermission } from '@/types/permission'

export const EMPTY_QUEUE: PermissionQueue = new Map()

/** Folds one snapshot into the queue — the whole update unit `session:status`
 *  and `session:list` both use, so seeding from a boot-time list and
 *  applying a live push are the same operation repeated once per entry. */
export function applySnapshot(queue: PermissionQueue, snapshot: HostedSessionSnapshot): PermissionQueue {
  const next = new Map(queue)
  if (snapshot.pendingPermissions.length === 0) {
    next.delete(snapshot.sessionKey)
  } else {
    next.set(snapshot.sessionKey, {
      repoId: snapshot.repoId,
      folder: snapshot.workspace.folder,
      title: snapshot.title,
      origin: snapshot.origin,
      startedAt: snapshot.startedAt,
      permissions: snapshot.pendingPermissions,
    })
  }
  return next
}

/** For boot (`session:list`) and for a renderer reload — every pending
 *  request reappears in its original order because `applySnapshot` is
 *  folded left to right over the same list a fresh render would use. */
export function seed(snapshots: readonly HostedSessionSnapshot[]): PermissionQueue {
  let queue: PermissionQueue = EMPTY_QUEUE
  for (const snapshot of snapshots) queue = applySnapshot(queue, snapshot)
  return queue
}

// Oldest requestedAt first, permissionId as a tiebreak; excludes an entry whose interaction is non-null.
export function ordered(queue: PermissionQueue): readonly QueuedPermission[] {
  const items: QueuedPermission[] = []
  for (const [sessionKey, entry] of queue) {
    for (const permission of entry.permissions) {
      if (permission.interaction !== null) continue
      items.push({ sessionKey, repoId: entry.repoId, folder: entry.folder, title: entry.title, origin: entry.origin, startedAt: entry.startedAt, permission })
    }
  }
  items.sort((a, b) => {
    const byTime = a.permission.requestedAt.localeCompare(b.permission.requestedAt)
    return byTime !== 0 ? byTime : a.permission.permissionId.localeCompare(b.permission.permissionId)
  })
  return items
}

// A question or plan card still counts toward the document title's "N requests waiting".
export function interactionCount(queue: PermissionQueue): number {
  let count = 0
  for (const entry of queue.values()) {
    for (const permission of entry.permissions) {
      if (permission.interaction !== null) count += 1
    }
  }
  return count
}

/** Everything except the given session's prompts — that session's page answers its own on screen. */
export function excludingSession(items: readonly QueuedPermission[], sessionKey: SessionKey | null): readonly QueuedPermission[] {
  return sessionKey === null ? items : items.filter((item) => item.sessionKey !== sessionKey)
}

/** A session's pending prompts that are plain permissions, oldest first. */
export function permissionsFor(snapshot: HostedSessionSnapshot): readonly QueuedPermission[] {
  return ordered(applySnapshot(EMPTY_QUEUE, snapshot))
}

export function pendingPermissionsOf(sessions: readonly HostedSessionSnapshot[]): { readonly items: readonly QueuedPermission[]; readonly waiting: number } {
  const queue = seed(sessions)
  const items = ordered(queue)
  return { items, waiting: items.length + interactionCount(queue) }
}
