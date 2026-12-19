// `repos.openConfig`: opens a registered repository's working-tree `.claude/port.config.json` in the system's default app. The path is built from the registry, never taken from the caller.
import type { AppContext } from '@/main/app/context'
import { pathOps } from '@/main/platform/paths'
import type { OpenConfigResult } from '@/types/adoption'
import type { RepoId } from '@/utils/repos'

type OpenConfigContext = Pick<AppContext, 'repos' | 'fs' | 'openPath'>

export async function openRepoConfig(ctx: OpenConfigContext, id: RepoId): Promise<OpenConfigResult> {
  const list = await ctx.repos.list()
  if (!list.ok) throw new Error(`port couldn't list repositories: ${list.message}`)
  const entry = list.repositories.find((repository) => repository.id === id)
  if (entry === undefined) return { ok: false, kind: 'not-registered' }

  const path = pathOps.join(entry.path, '.claude', 'port.config.json')
  if (!(await ctx.fs.exists(path))) return { ok: false, kind: 'missing', path }

  const message = await ctx.openPath(path)
  if (message !== '') return { ok: false, kind: 'open-failed', message }
  return { ok: true, path }
}
