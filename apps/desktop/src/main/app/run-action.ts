import type { AppContext } from '@/main/app/context'
import { featureUsage, succeeded } from '@/main/app/feature-usage'
import type { AnyAction } from '@/main/app/router'

/** Parses the raw request, runs the action and counts it as a feature use once it settles; telemetry never changes the outcome. */
export async function runAction(ctx: AppContext, action: AnyAction, raw: unknown): Promise<unknown> {
  let ok = false
  try {
    // The union of every action's `run` erases the per-action input type, so the call is cast once here.
    const run = action.run as (ctx: AppContext, input: unknown) => unknown
    const result = await run(ctx, action.input.parse(raw))
    ok = succeeded(result)
    return result
  } finally {
    const usage = featureUsage(action, ok)
    if (usage !== null) ctx.telemetry.track('feature_used', usage)
  }
}
