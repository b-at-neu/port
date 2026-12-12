// `install-id.json`'s only writer. An unreadable file or a failed first write yields no identity: sending under a new ID would split one install in two.
import { z } from 'zod'
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { AppContext } from '@/main/app/context'

const CURRENT_VERSION = 1

const installIdSchema = z.strictObject({ version: z.literal(CURRENT_VERSION), installId: z.uuid() }).nullable()

function installIdStore(ctx: Pick<AppContext, 'fs' | 'paths'>) {
  const file = pathOps.join(ctx.paths.userData, 'install-id.json')
  return createJsonStore({ file, version: CURRENT_VERSION, schema: installIdSchema, initial: null, unreadable: 'read-only', fs: ctx.fs })
}

export async function loadInstallId(ctx: Pick<AppContext, 'fs' | 'paths'>, newId: () => string): Promise<string | null> {
  const store = installIdStore(ctx)
  await store.load()
  if (store.status().kind === 'unreadable') return null
  const stored = store.value()
  if (stored !== null) return stored.installId
  const installId = newId()
  const written = await store.write({ version: CURRENT_VERSION, installId })
  return written.ok ? installId : null
}

/** The stored ID, or `null` when there is none or it is unreadable. Never writes. */
export async function peekInstallId(ctx: Pick<AppContext, 'fs' | 'paths'>): Promise<string | null> {
  const store = installIdStore(ctx)
  await store.load()
  if (store.status().kind === 'unreadable') return null
  return store.value()?.installId ?? null
}
