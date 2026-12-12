// `analyze.status`: whether the two standards documents exist on the integration branch, how old they are, and whether an analyze session is already open.
import type { AppContext } from '@/main/app/context'
import { isReadyEntry } from '@/main/repos'
import { readAtDefaultRef } from '@/main/repos/config/harness'
import type { AnalyzeStatusReply, DocState } from '@/types/analyze'
import { docTargets } from '@/utils/analyze/documents'
import type { RepoId } from '@/utils/repos'

type Read = { readonly ok: true; readonly state: DocState } | { readonly ok: false; readonly message: string }

async function docState(ctx: AppContext, root: string, configured: string | null, path: string): Promise<Read> {
  if (configured === null) return { ok: true, state: { path: null, state: 'unset', updatedAt: null } }
  const read = await readAtDefaultRef(ctx, root, path)
  if (!read.ok) return read.kind === 'not-found' ? { ok: true, state: { path, state: 'missing', updatedAt: null } } : { ok: false, message: read.message }
  const log = await ctx.git(['log', '-1', '--format=%cI', 'refs/remotes/origin/HEAD', '--', path], root)
  if (!log.ok) return { ok: false, message: `Couldn't read the history of ${path}.` }
  const updatedAt = log.stdout.trim()
  return { ok: true, state: { path, state: 'present', updatedAt: updatedAt === '' ? null : updatedAt } }
}

export async function analyzeStatus(ctx: AppContext, input: { readonly repoId: RepoId }): Promise<AnalyzeStatusReply> {
  const list = await ctx.repos.list()
  if (!list.ok) return { ok: false, message: list.message }
  const entry = list.repositories.find((candidate) => candidate.id === input.repoId)
  if (entry === undefined || !isReadyEntry(entry)) return { ok: false, message: 'This repository is not available.' }

  const targets = docTargets(entry.config.docs)
  const engineering = await docState(ctx, entry.path, entry.config.docs?.engineering ?? null, targets.engineering)
  if (!engineering.ok) return engineering
  const design = await docState(ctx, entry.path, entry.config.docs?.design ?? null, targets.design)
  if (!design.ok) return design

  const running = ctx.live.hostedStore.list().find((snapshot) => snapshot.repoId === input.repoId && snapshot.flow?.name === 'analyze' && snapshot.phase !== 'ended')
  return { ok: true, engineering: engineering.state, design: design.state, running: running?.sessionKey ?? null }
}
