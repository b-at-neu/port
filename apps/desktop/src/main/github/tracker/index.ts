import type { Tracker } from '@/types/tracker'
import { createEtagCache } from '@/main/github/conditional'
import type { GitHubTrackerContext } from '@/main/github/context'
import { applyLabels, postComment, postIssueBody } from '@/main/github/writes/apply'
import { writeLedger } from '@/main/github/writes/ledger-comment'
import { addBlockedBy, linkParent } from '@/main/github/writes/ticket-links'
import { createIssue, updateIssue, type IssueKindRead } from '@/main/github/writes/tickets'
import { readNodeIds } from '@/main/github/tracker/node-ids'
import type { GitHubRepoRef } from '@/types/github'
import { readBoardIssues } from '@/main/github/tracker/board'
import { fetchBacklog } from '@/main/github/tracker/backlog'
import { fetchBacklogDetail } from '@/main/github/tracker/backlog-detail'
import { fetchGatePreflight } from '@/main/github/tracker/gate'
import { fetchClaimPreflight, fetchItemsByNumber } from '@/main/github/tracker/items'
import { readItemStates } from '@/main/github/tracker/item-states'
import { readLedger } from '@/main/github/tracker/ledger'
import { precheckIssues } from '@/main/github/tracker/precheck'
import { searchTickets } from '@/main/github/tracker/search'
import { fetchTicketContext } from '@/main/github/tracker/ticket-context'

async function readIssueKind(ctx: GitHubTrackerContext, repo: GitHubRepoRef, number: number): Promise<IssueKindRead> {
  const read = await fetchClaimPreflight(ctx, { repo, number })
  return read.ok ? { ok: true, kind: read.item?.kind ?? null } : { ok: false, message: read.message }
}

/** Binds the GitHub context slices once and owns the ETag cache the issues-list pre-check compares against. */
export function createGithubTracker(ctx: GitHubTrackerContext): Tracker {
  const cache = createEtagCache()
  return {
    readBoardIssues: (params) => readBoardIssues(ctx, params),
    readItemsByNumber: (params) => fetchItemsByNumber(ctx, params),
    readItemStates: (params) => readItemStates(ctx, params),
    readClaimPreflight: (params) => fetchClaimPreflight(ctx, params),
    readGatePreflight: (params) => fetchGatePreflight(ctx, params),
    listBacklog: (params) => fetchBacklog(ctx, params),
    readTicket: (params) => fetchBacklogDetail(ctx, params),
    searchTickets: (params) => searchTickets(ctx, params),
    readTicketContext: (params) => fetchTicketContext(ctx, params),
    readLedger: (params) => readLedger(ctx, params),
    writeLedger: (params) => writeLedger(ctx, { repo: `${params.owner}/${params.name}`, issue: params.issue, ref: params.ref, body: params.body, scratchDir: params.scratchDir }),
    precheck: (params) => precheckIssues(ctx, { cache, ...params }),
    forget: (repoId) => {
      cache.forget(repoId)
    },
    postPlanBody: (params) => postIssueBody(ctx, params),
    postComment: (params) => postComment(ctx, params),
    mirrorIssue: (params) => applyLabels({ ...ctx, tracker: { readItemsByNumber: (p) => fetchItemsByNumber(ctx, p) } }, { ...params, kind: 'issue' }),
    createTicket: (params) => createIssue(ctx, params),
    updateTicket: (params) => updateIssue(ctx, (number) => readIssueKind(ctx, params.target.repo, number), params),
    linkParent: (params) => linkParent(ctx, (numbers) => readNodeIds(ctx, params.target.repo, numbers), params),
    addBlockedBy: (params) => addBlockedBy(ctx, (numbers) => readNodeIds(ctx, params.target.repo, numbers), params),
  }
}
