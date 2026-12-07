// Picks the vendor per call from the repository's own config. Issue-kind refs go to Linear on a Linear repository; pull requests, and every repository that is not on Linear, stay on GitHub.
import type { LinearTracker } from '@/main/linear/tracker'
import { appendAudit } from '@/main/github/writes/audit'
import type { Platform } from '@/main/platform'
import type { Repos } from '@/main/repos'
import { readOwnership } from '@/main/repos/ownership'
import type { ItemsByNumberFetch, ItemStateName, ItemStatesRead } from '@/types/github'
import type { ItemRef, Tracker } from '@/types/tracker'
import type { LabelAuditEntry, ObservedItem, OwnershipKind, WriteOutcome } from '@/types/writes'
import { refKey } from '@/utils/pipeline/item-ref'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

type RouterContext = Pick<Platform, 'git' | 'fs' | 'clock'>

interface LinearRepo {
  readonly config: ResolvedRepoConfig
}

interface WriteTarget {
  readonly repo: string
  readonly repoId: RepoId
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly action: string
  readonly repoRoot: string
  readonly auditDir: string
  readonly observed: ObservedItem | null
  readonly commentBytes: number | null
  readonly writeId?: string
}

const isIssue = (ref: ItemRef): boolean => ref.kind === 'issue'

export function createRoutedTracker(ctx: RouterContext, deps: { readonly github: Tracker; readonly linear: LinearTracker; readonly repos: Repos }): Tracker {
  const { github, linear, repos } = deps

  /** An unknown repository, an unready one or a list that cannot be read falls back to GitHub, as before Linear existed. */
  async function linearRepoOf(repo: string): Promise<LinearRepo | null> {
    const list = await repos.list()
    if (!list.ok) return null
    for (const entry of list.repositories) {
      if ('config' in entry && entry.config.repo === repo && entry.config.tracker === 'linear') return { config: entry.config }
    }
    return null
  }

  /** Ownership is checked before every Linear write, and every attempt leaves one audit entry. */
  async function audited(target: WriteTarget, run: () => Promise<WriteOutcome>): Promise<WriteOutcome> {
    const ownership = await readOwnership(ctx, { repoRoot: target.repoRoot, repo: target.repo })
    const ownershipKind: OwnershipKind = ownership.kind
    const outcome: WriteOutcome = ownership.kind === 'unreadable' ? { kind: 'ownership-unreadable', path: ownership.path, message: ownership.message } : await run()
    const entry: LabelAuditEntry = {
      at: ctx.clock.now().toISOString(),
      repo: target.repo,
      repoId: target.repoId,
      kind: target.kind,
      number: target.number,
      action: target.action,
      ownership: ownershipKind,
      precondition: null,
      observed: target.observed,
      call: outcome.kind === 'applied' ? outcome.argv : null,
      commentBytes: target.commentBytes,
      result: outcome,
      ...(target.writeId === undefined ? {} : { writeId: target.writeId }),
    }
    await appendAudit(target.auditDir, entry)
    return outcome
  }

  return {
    async readBoardIssues(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.readBoardIssues(params) : linear.readBoardIssues(repo.config, params)
    },

    async listBacklog(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.listBacklog(params) : linear.listBacklog(repo.config, params)
    },

    async readTicket(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.readTicket(params) : linear.readTicket(repo.config, params)
    },

    async searchTickets(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.searchTickets(params) : linear.searchTickets(repo.config, params)
    },

    async readTicketContext(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.readTicketContext(params) : linear.readTicketContext(repo.config, params)
    },

    async readLedger(params) {
      const repo = await linearRepoOf(`${params.owner}/${params.name}`)
      return repo === null ? github.readLedger(params) : linear.readLedger(repo.config, params)
    },

    async writeLedger(params) {
      const repo = await linearRepoOf(`${params.owner}/${params.name}`)
      return repo === null ? github.writeLedger(params) : linear.writeLedger(repo.config, params)
    },

    async precheck(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.precheck(params) : linear.precheck(repo.config, params)
    },

    forget(repoId) {
      github.forget(repoId)
      linear.forget(repoId)
    },

    async readItemsByNumber(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      if (repo === null) return github.readItemsByNumber(params)
      const [fromLinear, fromGithub] = await Promise.all([
        linear.readItemsByNumber(repo.config, { ...params, refs: params.refs.filter(isIssue) }),
        params.refs.some((ref) => !isIssue(ref)) ? github.readItemsByNumber({ ...params, refs: params.refs.filter((ref) => !isIssue(ref)) }) : Promise.resolve(null),
      ])
      if (!fromLinear.ok) return fromLinear
      if (fromGithub === null) return fromLinear
      if (!fromGithub.ok) return fromGithub
      const merged: ItemsByNumberFetch = { ok: true, resolved: [...fromLinear.resolved, ...fromGithub.resolved], unavailable: [...fromLinear.unavailable, ...fromGithub.unavailable], fetchedAt: fromGithub.fetchedAt }
      return merged
    },

    async readItemStates(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      if (repo === null) return github.readItemStates(params)
      const [fromLinear, fromGithub]: [ItemStatesRead, ItemStatesRead | null] = await Promise.all([
        linear.readItemStates(repo.config, { ...params, refs: params.refs.filter(isIssue) }),
        params.refs.some((ref) => !isIssue(ref)) ? github.readItemStates({ ...params, refs: params.refs.filter((ref) => !isIssue(ref)) }) : Promise.resolve(null),
      ])
      if (!fromLinear.ok) return fromLinear
      if (fromGithub === null) return fromLinear
      if (!fromGithub.ok) return fromGithub
      const states = new Map<string, ItemStateName | null>([...fromLinear.states, ...fromGithub.states])
      return { ok: true, states: new Map(params.refs.map((ref) => [refKey(ref), states.get(refKey(ref)) ?? null])) }
    },

    async readClaimPreflight(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.readClaimPreflight(params) : linear.readClaimPreflight(repo.config, params)
    },

    async readGatePreflight(params) {
      const repo = await linearRepoOf(`${params.repo.owner}/${params.repo.name}`)
      return repo === null ? github.readGatePreflight(params) : linear.readGatePreflight(repo.config, params)
    },

    async postComment(params) {
      const { request } = params
      const repo = request.kind === 'issue' ? await linearRepoOf(request.repo) : null
      if (repo === null) return github.postComment(params)
      return audited({ ...request, repoRoot: params.repoRoot, auditDir: params.auditDir, observed: null, commentBytes: Buffer.byteLength(request.body, 'utf8') }, () => linear.postComment(repo.config, params))
    },

    async postPlanBody(params) {
      const { request } = params
      const repo = request.kind === 'issue' ? await linearRepoOf(request.repo) : null
      if (repo === null) return github.postPlanBody(params)
      return audited({ ...request, repoRoot: params.repoRoot, auditDir: params.auditDir, observed: null, commentBytes: Buffer.byteLength(request.body, 'utf8') }, () => linear.postPlanBody(repo.config, params))
    },

    async mirrorIssue(params) {
      const repo = await linearRepoOf(params.repo)
      if (repo === null) return github.mirrorIssue(params)
      return audited({ ...params, kind: 'issue', commentBytes: null }, () => linear.mirrorIssue(repo.config, params))
    },
  }
}
