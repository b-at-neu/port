// Publishes the approved mockups to the screenshots branch through the app's own copy of the artifacts checker, and reads back the URLs each one renders from.
import { z } from 'zod'
import type { AppContext } from '@/main/app/context'
import { pathOps } from '@/main/platform/paths'
import type { ApprovedMockup, PublishedMockup } from '@/utils/scope/mockups'

const PUBLISH_TIMEOUT_MS = 120_000

const published = z.array(z.object({ label: z.string(), url: z.string().url() }))

export type PublishResult = { readonly ok: true; readonly urls: readonly PublishedMockup[] } | { readonly ok: false; readonly reason: string }

export interface PublishParams {
  readonly cwd: string
  /** The run's temp folder; each entry's `file` is relative to it. */
  readonly dir: string
  readonly key: string
  readonly entries: readonly ApprovedMockup[]
}

export async function publishMockups(ctx: Pick<AppContext, 'run' | 'fs' | 'artifactsScript'>, params: PublishParams): Promise<PublishResult> {
  const manifest = pathOps.join(params.dir, 'manifest.json')
  const out = pathOps.join(params.dir, 'published.json')
  const wrote = await ctx.fs.writeJsonAtomic(
    manifest,
    params.entries.flatMap((entry) => [
      { file: entry.light.file, label: entry.label },
      { file: entry.dark.file, label: `${entry.label} (dark)` },
    ]),
  )
  if (!wrote.ok) return { ok: false, reason: wrote.message }
  const result = await ctx.run('node', [ctx.artifactsScript, 'mockups', manifest, '--dir', params.dir, '--key', params.key, '--out', out], { cwd: params.cwd, timeoutMs: PUBLISH_TIMEOUT_MS })
  if (!result.ok) {
    if (result.kind !== 'nonzero') return { ok: false, reason: result.kind }
    const last = result.stderr.trim().split('\n').at(-1)
    return { ok: false, reason: last === undefined || last === '' ? `exited ${String(result.code)}` : last }
  }
  const read = await ctx.fs.readJson(out)
  if (!read.ok) return { ok: false, reason: read.message }
  const parsed = published.safeParse(read.value)
  const urls = parsed.success ? foldPairs(parsed.data) : null
  return urls === null ? { ok: false, reason: 'the publisher returned an unreadable result' } : { ok: true, urls }
}

/** The publisher returns light then dark per mockup; a count or label that doesn't pair up is unreadable. */
function foldPairs(items: readonly { label: string; url: string }[]): readonly PublishedMockup[] | null {
  if (items.length % 2 !== 0) return null
  const folded: PublishedMockup[] = []
  for (let index = 0; index < items.length; index += 2) {
    const light = items[index]
    const dark = items[index + 1]
    if (light === undefined || dark === undefined || dark.label !== `${light.label} (dark)`) return null
    folded.push({ label: light.label, url: light.url, darkUrl: dark.url })
  }
  return folded
}
