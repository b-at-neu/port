// Starts a flow session: a hosted session carrying the flow's bundled prompt and policy, optionally in its own worktree and branch.
import type { AppContext } from '@/main/app/context'
import { buildFlowLaunch } from '@/main/features/flow/launch'
import { FLOW_DEFINITIONS, validateDefinition, type FlowDefinition } from '@/main/features/flow/definitions'
import { isReadyEntry } from '@/main/repos'
import { resolveWorkspace } from '@/main/repos/worktree/resolve'
import { createSessionWorktree, removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'
import type { FlowTag } from '@/types/flow'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionWorkspace } from '@/types/workspace'
import type { RepoId } from '@/utils/repos'

const TITLE_SUBJECT_MAX = 80

export type FlowStartTarget = { readonly kind: 'main' } | { readonly kind: 'worktree'; readonly branch: string; readonly base: string | null }

export interface FlowStartInput {
  readonly repoId: RepoId
  readonly flow: string
  readonly target: FlowStartTarget
  readonly subject: string
  /** The first message the flow session is sent. */
  readonly message: string
}

export type FlowStartResult =
  | { readonly ok: true; readonly snapshot: HostedSessionSnapshot; readonly reused: boolean }
  | { readonly ok: false; readonly kind: 'repo-unavailable' | 'at-capacity' | 'start-failed'; readonly reason: string }

function titleFor(label: string, subject: string): string {
  return `${label}: ${subject.length > TITLE_SUBJECT_MAX ? `${subject.slice(0, TITLE_SUBJECT_MAX - 1)}…` : subject}`
}

/** A worktree and branch made for a start that then failed: removed so the next attempt finds neither. */
async function discardWorktree(ctx: AppContext, root: string, path: string, branch: string): Promise<void> {
  const removed = await removeSessionWorktreeAt(ctx, { path, force: true, reason: 'start failed' })
  if (removed.outcome === 'failed') console.error(`[flow] could not remove worktree '${path}' after a failed start: ${removed.message}`)
  const deleted = await ctx.git(['branch', '-D', branch], root)
  if (!deleted.ok) console.error(`[flow] could not delete branch '${branch}' after a failed start`)
}

/** An unknown flow or a target of the wrong kind is a caller bug and throws; every operator-reachable failure is a value. */
export async function startFlow(ctx: AppContext, input: FlowStartInput, definitions: Readonly<Record<string, FlowDefinition>> = FLOW_DEFINITIONS): Promise<FlowStartResult> {
  const definition = definitions[input.flow]
  if (definition === undefined) throw new Error(`flow.start named unknown flow '${input.flow}'`)
  validateDefinition(definition)
  if (input.target.kind !== definition.target) throw new Error(`flow '${input.flow}' targets '${definition.target}', not '${input.target.kind}'`)

  const list = await ctx.repos.list()
  if (!list.ok) return { ok: false, kind: 'repo-unavailable', reason: list.message }
  const repository = list.repositories.find((candidate) => candidate.id === input.repoId)
  if (repository === undefined || !isReadyEntry(repository)) return { ok: false, kind: 'repo-unavailable', reason: 'This repository is not available.' }

  const { hostedStore } = ctx.live
  const findRunning = () => hostedStore.list().find((snapshot) => snapshot.repoId === input.repoId && snapshot.flow?.name === input.flow && snapshot.phase !== 'ended')
  const running = definition.concurrent === true ? undefined : findRunning()
  if (running !== undefined) return { ok: true, snapshot: running, reused: true }

  const tag: FlowTag = { name: definition.name, label: definition.label, subject: input.subject }
  const availability = (await definition.available?.(ctx, repository)) ?? { kind: 'ready' as const }
  if (availability.kind !== 'ready') return { ok: false, kind: 'repo-unavailable', reason: availability.kind === 'hidden' ? `${definition.label} is turned off for this repository.` : availability.reason === 'linear-key' ? 'Add a Linear API key on Repositories to create tickets.' : 'Finish setting up this repository first.' }

  let workspace: SessionWorkspace
  let created: { readonly root: string; readonly path: string; readonly branch: string } | null = null
  if (input.target.kind === 'main') {
    workspace = (await resolveWorkspace(ctx, repository.path, list.repositories)).workspace
  } else {
    const worktree = await createSessionWorktree(ctx, { root: repository.path, branch: input.target.branch, ...(input.target.base !== null ? { base: input.target.base } : {}) })
    if (!worktree.ok) return { ok: false, kind: 'start-failed', reason: worktree.message }
    created = { root: repository.path, path: worktree.path, branch: worktree.branch }
    workspace = (await resolveWorkspace(ctx, worktree.path, list.repositories)).workspace
  }

  const discard = async () => {
    if (created !== null) await discardWorktree(ctx, created.root, created.path, created.branch)
  }

  const raced = definition.concurrent === true ? undefined : findRunning()
  if (raced !== undefined) {
    await discard()
    return { ok: true, snapshot: raced, reused: true }
  }

  const built = await buildFlowLaunch(ctx, definition, tag, { entry: repository, cwd: workspace.folder })
  if (!built.ok) {
    await discard()
    return { ok: false, kind: 'start-failed', reason: built.message }
  }

  const started = await hostedStore.start({ repoId: input.repoId, mode: { kind: 'fresh' }, workspace, initialTitle: titleFor(definition.label, input.subject), flow: built.launch })
  if (!started.ok) {
    if (created !== null) await discardWorktree(ctx, created.root, created.path, created.branch)
    if (started.kind === 'at-capacity') return { ok: false, kind: 'at-capacity', reason: `${String(started.limit)} sessions are already open.` }
    return { ok: false, kind: 'start-failed', reason: `The session could not start (${started.kind}).` }
  }

  const sent = hostedStore.send(started.snapshot.sessionKey, input.message)
  if (!sent.ok) {
    await hostedStore.close(started.snapshot.sessionKey)
    if (created !== null) await discardWorktree(ctx, created.root, created.path, created.branch)
    return { ok: false, kind: 'start-failed', reason: 'The first message could not be sent.' }
  }
  return { ok: true, snapshot: started.snapshot, reused: false }
}
