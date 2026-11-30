import { z } from 'zod'

const ISSUE_FIELDS = `id identifier number title url description updatedAt completedAt canceledAt
    state { id name type }
    assignee { id displayName isMe }
    labels(first: 50) { nodes { id name } pageInfo { hasNextPage } }
    inverseRelations(first: 50) { nodes { type issue { number title url state { type } } } pageInfo { hasNextPage } }`

export const ISSUES_BY_NUMBER = `query IssuesByNumber($key: String!, $numbers: [Float!]) {
  issues(filter: { team: { key: { eq: $key } }, number: { in: $numbers } }, first: 50) {
    nodes { ${ISSUE_FIELDS} }
    pageInfo { hasNextPage }
  }
}`

export const TEAM_CATALOGUE = `query TeamCatalogue($key: String!, $port: String!, $needsYou: String!) {
  viewer { id }
  teams(filter: { key: { eq: $key } }, first: 2) {
    nodes { id states(first: 250) { nodes { id name type position } pageInfo { hasNextPage } } }
  }
  issueLabels(filter: { or: [{ name: { eqIgnoreCase: $port } }, { name: { eqIgnoreCase: $needsYou } }] }, first: 50) {
    nodes { id name isGroup team { id } }
  }
}`

export const ISSUE_UPDATE = `mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) {
    success
    issue { id state { id } assignee { id } labels(first: 50) { nodes { id } pageInfo { hasNextPage } } }
  }
}`

export const COMMENT_CREATE = `mutation CommentCreate($input: CommentCreateInput!) {
  commentCreate(input: $input) { success comment { url } }
}`

const nodeSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  description: z.string().nullable(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
  canceledAt: z.string().nullable(),
  state: z.object({ id: z.string(), name: z.string(), type: z.string() }),
  assignee: z.object({ id: z.string(), displayName: z.string(), isMe: z.boolean() }).nullable(),
  labels: z.object({ nodes: z.array(z.object({ id: z.string(), name: z.string() })), pageInfo: z.object({ hasNextPage: z.boolean() }) }),
  inverseRelations: z.object({
    nodes: z.array(z.object({ type: z.string(), issue: z.object({ number: z.number(), title: z.string(), url: z.string(), state: z.object({ type: z.string() }) }) })),
    pageInfo: z.object({ hasNextPage: z.boolean() }),
  }),
})

export const issuesSchema = z.object({ issues: z.object({ nodes: z.array(nodeSchema), pageInfo: z.object({ hasNextPage: z.boolean() }) }) })

export const catalogueSchema = z.object({
  viewer: z.object({ id: z.string() }),
  teams: z.object({
    nodes: z.array(z.object({ id: z.string(), states: z.object({ nodes: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), position: z.number() })), pageInfo: z.object({ hasNextPage: z.boolean() }) }) })),
  }),
  issueLabels: z.object({ nodes: z.array(z.object({ id: z.string(), name: z.string(), isGroup: z.boolean(), team: z.object({ id: z.string() }).nullable() })) }),
})

export const issueUpdateSchema = z.object({
  issueUpdate: z.object({
    success: z.boolean(),
    issue: z
      .object({
        id: z.string(),
        state: z.object({ id: z.string() }),
        assignee: z.object({ id: z.string() }).nullable(),
        labels: z.object({ nodes: z.array(z.object({ id: z.string() })), pageInfo: z.object({ hasNextPage: z.boolean() }) }),
      })
      .nullable(),
  }),
})

export const commentCreateSchema = z.object({ commentCreate: z.object({ success: z.boolean(), comment: z.object({ url: z.string() }).nullable() }) })

export type LinearIssueNode = z.infer<typeof nodeSchema>
export type TeamCatalogueRead = z.infer<typeof catalogueSchema>
