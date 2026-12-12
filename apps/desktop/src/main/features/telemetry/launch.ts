// `app-launch.json`'s only writer, and the launch-time events. An unreadable file means the previous version is unknown, so it never yields a false first launch or upgrade.
import { z } from 'zod'
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { AppContext } from '@/main/app/context'
import type { ToolProbe } from '@/main/features/telemetry/tools'
import { gitPreflight, launchEvents } from '@/utils/telemetry/funnel'

const CURRENT_VERSION = 1

const launchSchema = z.strictObject({ version: z.literal(CURRENT_VERSION), lastVersion: z.string() }).nullable()

type LaunchContext = Pick<AppContext, 'fs' | 'paths' | 'info' | 'telemetry' | 'funnel'>

export async function recordLaunch(ctx: LaunchContext, probe: Promise<ToolProbe>): Promise<void> {
  const store = createJsonStore({ file: pathOps.join(ctx.paths.userData, 'app-launch.json'), version: CURRENT_VERSION, schema: launchSchema, initial: null, unreadable: 'reset', fs: ctx.fs })
  await store.load()
  const current = ctx.info().app
  const unreadable = store.status().kind === 'unreadable'
  const stored = unreadable ? null : (store.value()?.lastVersion ?? null)
  const hasRegistry = await ctx.fs.exists(pathOps.join(ctx.paths.userData, 'registry.json'))
  if (unreadable || stored !== current) await store.write({ version: CURRENT_VERSION, lastVersion: current })
  const { git, versions } = await probe
  for (const emitted of launchEvents({ stored, unreadable, current, hasRegistry, versions })) {
    if (emitted.event === 'first_launch') ctx.telemetry.track('first_launch', emitted.props)
    else if (emitted.event === 'app_launched') ctx.telemetry.track('app_launched', emitted.props)
    else ctx.telemetry.track('update_installed', emitted.props)
  }
  ctx.funnel.preflight(gitPreflight(git))
}
