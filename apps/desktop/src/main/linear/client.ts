import type { z } from 'zod'
import { resolveLinearKey, type LinearKeyRefusalKind } from '@/main/linear/credential'
import { messageOf } from '@/main/platform/linear-wire'
import type { Platform } from '@/main/platform'
import type { LinearFailureKind, LinearSetupGate } from '@/types/linear'

export type LinearFailure = { readonly ok: false; readonly kind: LinearFailureKind | LinearKeyRefusalKind | 'team-not-found'; readonly message: string }

export type LinearResult<T> = { readonly ok: true; readonly value: T } | LinearFailure

export type LinearContext = Pick<Platform, 'secrets' | 'env' | 'linearHttp'> & {
  /** Absent on the setup gate's own reads, so a failing check never invalidates itself. */
  readonly linearSetup?: Pick<LinearSetupGate, 'failed'>
}

/** Runs one document. A candidate `key` skips resolution, which `linear.save` uses to verify before storing. */
export async function runLinear<S extends z.ZodType>(ctx: LinearContext, document: string, variables: Record<string, unknown>, schema: S, key?: string): Promise<LinearResult<z.infer<S>>> {
  let apiKey = key
  if (apiKey === undefined) {
    const resolved = await resolveLinearKey(ctx)
    if (!resolved.ok) return { ok: false, kind: resolved.kind, message: resolved.message }
    apiKey = resolved.key
  }
  const reply = await ctx.linearHttp({ query: document, variables, apiKey })
  if (!reply.ok) {
    ctx.linearSetup?.failed(reply.kind)
    return { ok: false, kind: reply.kind, message: reply.message }
  }
  const parsed = schema.safeParse(reply.data)
  if (!parsed.success) {
    ctx.linearSetup?.failed('unparseable')
    return { ok: false, kind: 'unparseable', message: messageOf('unparseable', '') }
  }
  return { ok: true, value: parsed.data }
}
