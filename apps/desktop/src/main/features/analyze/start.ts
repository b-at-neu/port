// `analyze.start`: picks the run's branch, fetches the integration branch and starts the analyze flow in its own worktree.
import type { AppContext } from '@/main/app/context'
import { startFlow } from '@/main/features/flow/start'
import { isReadyEntry } from '@/main/repos'
import { readAtDefaultRef, remoteBranches } from '@/main/repos/config/harness'
import { pathOps } from '@/main/platform/paths'
import type { AnalyzeStartReply } from '@/types/analyze'
import type { ReadyEntry } from '@/types/actions'
import { docTargets, isSafeDocPath, pickAnalyzeBranch } from '@/utils/analyze/documents'
import type { RepoId } from '@/utils/repos'

type DocFacts = 'present' | 'missing' | 'unset'

async function stateOf(ctx: AppContext, root: string, configured: string | null, path: string): Promise<DocFacts> {
  if (configured === null) return 'unset'
  return (await readAtDefaultRef(ctx, root, path)).ok ? 'present' : 'missing'
}

async function lastAnalyzeFact(ctx: AppContext, entry: ReadyEntry, engineeringPath: string): Promise<string[]> {
  const log = await ctx.git(['log', '-1', '--format=%h %cs', `origin/${entry.config.branches.integration}`, '--', engineeringPath], entry.path)
  const last = log.ok ? log.stdout.trim() : ''
  if (last === '') return ['- Last analyze: unknown']
  const [sha = '', date = ''] = last.split(' ')
  return [`- Last analyze: ${sha} (${date}), the last commit to the engineering document`]
}

/** The facts the prompt reads instead of re-deriving them: where the documents go, what exists, and which templates to fill. */
export async function factsMessage(ctx: AppContext, entry: ReadyEntry): Promise<string> {
  const targets = docTargets(entry.config.docs)
  const engineering = await stateOf(ctx, entry.path, entry.config.docs?.engineering ?? null, targets.engineering)
  const design = await stateOf(ctx, entry.path, entry.config.docs?.design ?? null, targets.design)
  const templates = pathOps.join(ctx.stagePrompts, 'flows', 'templates')
  const checks = (entry.config.checks ?? []).map((check) => check.run)
  const lastAnalyze = engineering === 'present' ? await lastAnalyzeFact(ctx, entry, targets.engineering) : []
  return [
    `Analyze ${entry.config.repo}.`,
    `- Integration branch: ${entry.config.branches.integration}`,
    `- Engineering document: ${targets.engineering} (${engineering})`,
    `- Design document: ${targets.design} (${design})`,
    `- Mode: ${engineering === 'present' ? 're-run' : 'first run'}`,
    ...lastAnalyze,
    `- Engineering template: ${pathOps.join(templates, 'ENGINEERING.template.md')}`,
    `- Design template: ${pathOps.join(templates, 'DESIGN.template.md')}`,
    `- Scaffolder skill template: ${pathOps.join(templates, 'SCAFFOLDER.template.md')}`,
    `- Auditor skill template: ${pathOps.join(templates, 'AUDITOR.template.md')}`,
    `- Skill recipe: ${pathOps.join(ctx.stagePrompts, 'flows', 'analyze-skills.md')}`,
    `- Checks: ${checks.length === 0 ? 'none' : checks.join('; ')}`,
  ].join('\n')
}

export async function startAnalyze(ctx: AppContext, input: { readonly repoId: RepoId }): Promise<AnalyzeStartReply> {
  const list = await ctx.repos.list()
  if (!list.ok) return { ok: false, kind: 'repo-unavailable', reason: list.message }
  const entry = list.repositories.find((candidate) => candidate.id === input.repoId)
  if (entry === undefined || !isReadyEntry(entry)) return { ok: false, kind: 'repo-unavailable', reason: 'This repository is not available.' }

  for (const configured of [entry.config.docs?.engineering ?? null, entry.config.docs?.design ?? null]) {
    if (configured !== null && !isSafeDocPath(configured)) return { ok: false, kind: 'unsafe-path', reason: `${configured} in docs isn't a safe document path.` }
  }

  const { integration } = entry.config.branches
  const fetched = await ctx.git(['fetch', 'origin', integration], entry.path)
  if (!fetched.ok) return { ok: false, kind: 'start-failed', reason: `Couldn't fetch ${integration} from origin.` }

  const local = await ctx.git(['branch', '--list', '--format=%(refname:short)'], entry.path)
  const remote = await remoteBranches(ctx, entry.path)
  const taken = [...(local.ok ? local.stdout.split('\n').map((line) => line.trim()) : []), ...(remote.ok ? remote.names : [])]
  const branch = pickAnalyzeBranch(ctx.clock.now().toISOString().slice(0, 10), taken)

  const started = await startFlow(ctx, {
    repoId: input.repoId,
    flow: 'analyze',
    target: { kind: 'worktree', branch, base: `origin/${integration}` },
    subject: entry.config.name,
    message: await factsMessage(ctx, entry),
  })
  return started.ok ? { ok: true, sessionKey: started.snapshot.sessionKey, reused: started.reused } : started
}
