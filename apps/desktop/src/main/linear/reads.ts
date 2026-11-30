import { z } from 'zod'
import { runLinear, type LinearContext, type LinearResult } from '@/main/linear/client'

const VIEWER = 'query Viewer { viewer { id name email organization { name urlKey } } }'

const TEAM = 'query Team($key: String!) { teams(filter: { key: { eq: $key } }, first: 2) { nodes { id key name } } }'

const TEAMS = 'query Teams { teams(first: 100) { nodes { id key name } pageInfo { hasNextPage } } }'

const ISSUES_UPDATED_SINCE = `query IssuesUpdatedSince($key: String!, $since: DateTimeOrDuration!, $cursor: String) {
  issues(filter: { team: { key: { eq: $key } }, updatedAt: { gte: $since } }, first: 50, after: $cursor, orderBy: updatedAt) {
    nodes { id identifier updatedAt }
    pageInfo { hasNextPage endCursor }
  }
}`

const viewerSchema = z.object({
  viewer: z.object({ id: z.string(), name: z.string(), email: z.string(), organization: z.object({ name: z.string(), urlKey: z.string() }) }),
})

const teamSchema = z.object({ teams: z.object({ nodes: z.array(z.object({ id: z.string(), key: z.string(), name: z.string() })) }) })

const teamsSchema = z.object({
  teams: z.object({ nodes: z.array(z.object({ id: z.string(), key: z.string(), name: z.string() })), pageInfo: z.object({ hasNextPage: z.boolean() }) }),
})

const issuesSchema = z.object({
  issues: z.object({
    nodes: z.array(z.object({ id: z.string(), identifier: z.string(), updatedAt: z.string() })),
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
  }),
})

export type LinearViewer = z.infer<typeof viewerSchema>['viewer']
export type LinearTeam = z.infer<typeof teamSchema>['teams']['nodes'][number]
export type LinearIssueRef = z.infer<typeof issuesSchema>['issues']['nodes'][number]

/** A page cap bounds one change check; hitting it means the caller must do a full read. */
const MAX_PAGES = 10

export interface IssuesChanged {
  readonly changed: readonly LinearIssueRef[]
  /** The largest `updatedAt` seen, never the local clock; `since` when nothing changed. */
  readonly cursor: string
  readonly complete: boolean
}

export async function readViewer(ctx: LinearContext, key?: string): Promise<LinearResult<LinearViewer>> {
  const result = await runLinear(ctx, VIEWER, {}, viewerSchema, key)
  return result.ok ? { ok: true, value: result.value.viewer } : result
}

export async function readTeam(ctx: LinearContext, teamKey: string): Promise<LinearResult<LinearTeam>> {
  const result = await runLinear(ctx, TEAM, { key: teamKey }, teamSchema)
  if (!result.ok) return result
  const [team] = result.value.teams.nodes
  if (team === undefined) return { ok: false, kind: 'team-not-found', message: `No Linear team with key ${teamKey} is visible to this API key.` }
  return { ok: true, value: team }
}

export interface LinearTeams {
  readonly teams: readonly LinearTeam[]
  /** `false` when the key sees more teams than one page holds. */
  readonly complete: boolean
}

export async function readTeams(ctx: LinearContext): Promise<LinearResult<LinearTeams>> {
  const result = await runLinear(ctx, TEAMS, {}, teamsSchema)
  if (!result.ok) return result
  const { nodes, pageInfo } = result.value.teams
  return { ok: true, value: { teams: [...nodes].sort((a, b) => a.key.localeCompare(b.key)), complete: !pageInfo.hasNextPage } }
}

type IssuesPage = z.infer<typeof issuesSchema>['issues']

function readIssuesPage(ctx: LinearContext, teamKey: string, since: string, after: string | null): Promise<LinearResult<IssuesPage>> {
  return runLinear(ctx, ISSUES_UPDATED_SINCE, { key: teamKey, since, cursor: after }, issuesSchema).then((result) => (result.ok ? { ok: true, value: result.value.issues } : result))
}

/** `gte`, so an issue updated in the same millisecond as the cursor is re-read, never missed; the caller dedupes by `id`. Any failed page fails the whole call. */
export async function issuesUpdatedSince(ctx: LinearContext, teamKey: string, since: string): Promise<LinearResult<IssuesChanged>> {
  const changed: LinearIssueRef[] = []
  let cursor = since
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await readIssuesPage(ctx, teamKey, since, after)
    if (!result.ok) return result
    const { nodes, pageInfo } = result.value
    for (const node of nodes) {
      changed.push(node)
      if (Date.parse(node.updatedAt) > Date.parse(cursor)) cursor = node.updatedAt
    }
    if (!pageInfo.hasNextPage || pageInfo.endCursor === null) return { ok: true, value: { changed, cursor, complete: true } }
    after = pageInfo.endCursor
  }
  return { ok: true, value: { changed, cursor, complete: false } }
}
