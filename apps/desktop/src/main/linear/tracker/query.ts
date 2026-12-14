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

const BOARD_FIELDS = `${ISSUE_FIELDS}
    parent { number }
    comments(last: 20) { nodes { body createdAt url } }`

const RELATION_FIELDS = `inverseRelations(first: 50) { nodes { type issue { number title url state { type } } } pageInfo { hasNextPage } }
    relations(first: 50) { nodes { type relatedIssue { number title url state { type } } } pageInfo { hasNextPage } }`

/** One page of the label-path board sweep; the filter is built per repository from its vocabulary. */
export const BOARD_SWEEP = `query BoardSweep($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 50, after: $after) {
    nodes { ${BOARD_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`

export const BOARD_BY_NUMBER = `query BoardByNumber($key: String!, $numbers: [Float!]) {
  issues(filter: { team: { key: { eq: $key } }, number: { in: $numbers } }, first: 50) {
    nodes { ${BOARD_FIELDS} }
    pageInfo { hasNextPage }
  }
}`

export const BOARD_LABELS = `query BoardLabels($key: String!, $filter: IssueLabelFilter!) {
  teams(filter: { key: { eq: $key } }, first: 2) {
    nodes { states(first: 250) { nodes { name } pageInfo { hasNextPage } } }
  }
  issueLabels(filter: $filter, first: 250) {
    nodes { name isGroup }
    pageInfo { hasNextPage }
  }
}`

export const BACKLOG = `query Backlog($key: String!) {
  issues(filter: { team: { key: { eq: $key } }, state: { type: { nin: ["completed", "canceled"] } } }, first: 100, orderBy: createdAt) {
    nodes {
      id number title url createdAt
      labels(first: 20) { nodes { name color } pageInfo { hasNextPage } }
      assignee { displayName isMe }
      children(first: 50) { nodes { number } pageInfo { hasNextPage } }
      parent { number title state { type } }
      ${RELATION_FIELDS}
    }
    pageInfo { hasNextPage }
  }
}`

export const CHILDREN = `query Children($ids: [ID!]) {
  issues(filter: { parent: { id: { in: $ids } } }, first: 250) {
    nodes {
      number title state { type } parent { id }
      inverseRelations(first: 50) { nodes { type issue { number title url state { type } } } pageInfo { hasNextPage } }
    }
    pageInfo { hasNextPage }
  }
}`

export const TICKET = `query Ticket($key: String!, $number: Float!) {
  issues(filter: { team: { key: { eq: $key } }, number: { eq: $number } }, first: 2) {
    nodes {
      id number title url description createdAt updatedAt
      state { type }
      creator { displayName isMe }
      assignee { displayName isMe }
      parent { number title url state { type } }
      ${RELATION_FIELDS}
    }
  }
}`

/** `searchIssues` is the current search field; the filter is built per call from the team key and the state types. */
export const SEARCH = `query SearchTickets($term: String!, $filter: IssueFilter, $first: Int) {
  searchIssues(term: $term, filter: $filter, first: $first) {
    totalCount
    nodes { number title url state { name type } labels(first: 20) { nodes { name } } }
  }
}`

export const TICKET_CONTEXT = `query TicketContext($key: String!, $number: Float!) {
  issues(filter: { team: { key: { eq: $key } }, number: { eq: $number } }, first: 2) {
    nodes {
      number title url description
      state { name type }
      labels(first: 50) { nodes { name } pageInfo { hasNextPage } }
      comments(last: 20) { nodes { body createdAt user { displayName isMe } } pageInfo { hasPreviousPage } }
      parent { number title url state { type } }
      children(first: 50) { nodes { number title url state { type } } pageInfo { hasNextPage } }
      ${RELATION_FIELDS}
    }
  }
}`

export const LEDGER_COMMENTS = `query LedgerComments($key: String!, $number: Float!) {
  issues(filter: { team: { key: { eq: $key } }, number: { eq: $number } }, first: 2) {
    nodes {
      id
      comments(first: 250) { nodes { id body user { isMe } } pageInfo { hasNextPage } }
    }
  }
}`

export const COMMENT_UPDATE = `mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {
  commentUpdate(id: $id, input: $input) { success }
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

export const TEAM_ID = `query TeamId($key: String!) {
  teams(filter: { key: { eq: $key } }, first: 2) { nodes { id } }
}`

export const TEAM_ID_AND_VIEWER = `query TeamIdAndViewer($key: String!) {
  viewer { id }
  teams(filter: { key: { eq: $key } }, first: 2) { nodes { id } }
}`

export const ISSUE_CREATE = `mutation IssueCreate($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { number identifier url } }
}`

export const RELATION_CREATE = `mutation RelationCreate($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) { success }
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

const hasNext = z.object({ hasNextPage: z.boolean() })
const stateType = z.object({ type: z.string() })
const person = z.object({ displayName: z.string(), isMe: z.boolean() })
const linkIssue = z.object({ number: z.number(), title: z.string(), url: z.string(), state: stateType })

function connection<T extends z.ZodType>(node: T) {
  return z.object({ nodes: z.array(node), pageInfo: hasNext })
}

const relationsSchema = {
  inverseRelations: connection(z.object({ type: z.string(), issue: linkIssue })),
  relations: connection(z.object({ type: z.string(), relatedIssue: linkIssue })),
}

const boardNodeSchema = nodeSchema.extend({ parent: z.object({ number: z.number() }).nullable(), comments: z.object({ nodes: z.array(z.object({ body: z.string(), createdAt: z.string(), url: z.string() })) }) })

const backlogNodeSchema = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  createdAt: z.string(),
  labels: connection(z.object({ name: z.string(), color: z.string().nullable() })),
  assignee: person.nullable(),
  children: connection(z.object({ number: z.number() })),
  parent: z.object({ number: z.number(), title: z.string(), state: stateType }).nullable(),
  ...relationsSchema,
})

const childNodeSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: stateType,
  parent: z.object({ id: z.string() }).nullable(),
  inverseRelations: relationsSchema.inverseRelations,
})

const ticketNodeSchema = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  description: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  state: stateType,
  creator: person.nullable(),
  assignee: person.nullable(),
  parent: z.object({ number: z.number(), title: z.string(), url: z.string(), state: stateType }).nullable(),
  ...relationsSchema,
})

const searchNodeSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  state: z.object({ name: z.string(), type: z.string() }),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }),
})

const contextNodeSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  description: z.string().nullable(),
  state: z.object({ name: z.string(), type: z.string() }),
  labels: connection(z.object({ name: z.string() })),
  comments: z.object({ nodes: z.array(z.object({ body: z.string(), createdAt: z.string(), user: person.nullable() })), pageInfo: z.object({ hasPreviousPage: z.boolean() }) }),
  parent: z.object({ number: z.number(), title: z.string(), url: z.string(), state: stateType }).nullable(),
  children: connection(linkIssue),
  ...relationsSchema,
})

export const searchSchema = z.object({ searchIssues: z.object({ totalCount: z.number(), nodes: z.array(searchNodeSchema) }) })
export const ticketContextSchema = z.object({ issues: z.object({ nodes: z.array(contextNodeSchema) }) })

export const boardSweepSchema = z.object({ issues: z.object({ nodes: z.array(boardNodeSchema), pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }) }) })
export const boardByNumberSchema = z.object({ issues: z.object({ nodes: z.array(boardNodeSchema), pageInfo: hasNext }) })
export const boardLabelsSchema = z.object({
  teams: z.object({ nodes: z.array(z.object({ states: connection(z.object({ name: z.string() })) })) }),
  issueLabels: connection(z.object({ name: z.string(), isGroup: z.boolean() })),
})
export const backlogSchema = z.object({ issues: connection(backlogNodeSchema) })
export const childrenSchema = z.object({ issues: connection(childNodeSchema) })
export const ticketSchema = z.object({ issues: z.object({ nodes: z.array(ticketNodeSchema) }) })
export const ledgerCommentsSchema = z.object({
  issues: z.object({
    nodes: z.array(z.object({ id: z.string(), comments: connection(z.object({ id: z.string(), body: z.string(), user: z.object({ isMe: z.boolean() }).nullable() })) })),
  }),
})
export const commentUpdateSchema = z.object({ commentUpdate: z.object({ success: z.boolean() }) })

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

export const teamIdSchema = z.object({ teams: z.object({ nodes: z.array(z.object({ id: z.string() })) }) })
export const teamIdAndViewerSchema = teamIdSchema.extend({ viewer: z.object({ id: z.string() }) })
export const issueCreateSchema = z.object({ issueCreate: z.object({ success: z.boolean(), issue: z.object({ number: z.number(), identifier: z.string(), url: z.string() }).nullable() }) })
export const relationCreateSchema = z.object({ issueRelationCreate: z.object({ success: z.boolean() }) })

export type LinearIssueNode = z.infer<typeof nodeSchema>
export type LinearBoardNode = z.infer<typeof boardNodeSchema>
export type LinearBacklogNode = z.infer<typeof backlogNodeSchema>
export type LinearChildNode = z.infer<typeof childNodeSchema>
export type LinearTicketNode = z.infer<typeof ticketNodeSchema>
export type LinearPerson = z.infer<typeof person>
export type TeamCatalogueRead = z.infer<typeof catalogueSchema>
