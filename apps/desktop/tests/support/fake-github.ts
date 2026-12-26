// An in-memory GitHub at the transport level: the reads answer from `items`, the `gh` writes mutate them. Anything else throws.
import { readFileSync } from 'node:fs'
import type { Platform } from '@/main/platform'
import type { CommandResult, GhResult, GitHubHttpResult, GitHubRequest } from '@/types/platform'

export interface FakeItem {
  readonly number: number
  readonly kind?: 'issue' | 'pull-request'
  readonly title?: string
  readonly state?: string
  readonly body?: string
  readonly labels?: readonly string[]
  readonly assignees?: readonly string[]
  readonly headRefName?: string
  readonly headRefOid?: string
  readonly baseRefName?: string
}

interface HeldItem {
  readonly number: number
  readonly kind: 'issue' | 'pull-request'
  readonly title: string
  readonly state: string
  body: string
  labels: string[]
  assignees: string[]
  readonly headRefName: string
  readonly headRefOid: string
  base: string | null
  comments: string[]
}

/** What a `gh pr create` or `gh release create` made; the fake keeps no item for them. */
export type CreatedOnGitHub =
  | { readonly kind: 'pull-request'; readonly base: string; readonly head: string; readonly title: string; readonly body: string; readonly assignee: string | null }
  | { readonly kind: 'release'; readonly tag: string; readonly target: string | null; readonly notes: string }

/** Answers a transport read the item model does not cover (release state, update feeds); `undefined` falls through to the item model. */
export type FakeRoute = (request: GitHubRequest, graphql: { readonly query: string; readonly variables: Readonly<Record<string, unknown>> }) => GitHubHttpResult | undefined

export interface FakeGitHub {
  readonly platform: Pick<Platform, 'githubHttp' | 'ghWrite' | 'git'>
  readonly created: readonly CreatedOnGitHub[]
  /** Branch name to tip sha, as the git data API reads and moves it. */
  readonly refs: Map<string, string>
  /** Branch to the tip it moves to right after its next ref read answers, as a push from someone else would. */
  readonly moveAfterLookup: Map<string, string>
  /** The files the commit at `branch`'s tip changed; empty for a tip this fake didn't make. */
  readonly filesAt: (branch: string) => Readonly<Record<string, string>>
  readonly labels: (number: number) => readonly string[]
  readonly assignees: (number: number) => readonly string[]
  readonly comments: (number: number) => readonly string[]
  readonly body: (number: number) => string
  /** The branch a pull request targets: its seeded `baseRefName`, or what the last `gh pr edit --base` set. */
  readonly base: (number: number) => string | null
  /** Makes the next transport read fail with `message`, once. */
  readonly failNextRead: (message: string) => void
  /** Makes every comment write fail with `stderr`. */
  readonly failComments: (stderr: string) => void
  /** Makes every `gh` write to `number` fail with `stderr`; the next write to any item fails when `number` is `null`, once. */
  readonly failWrites: (number: number | null, stderr: string) => void
}

const NOT_A_REPOSITORY: CommandResult = { ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'fatal: not a git repository' }

function nodeOf(item: HeldItem): Record<string, unknown> {
  return {
    __typename: item.kind === 'issue' ? 'Issue' : 'PullRequest',
    number: item.number,
    title: item.title,
    url: `https://github.com/o/r/${item.kind === 'issue' ? 'issues' : 'pull'}/${String(item.number)}`,
    state: item.state,
    body: item.body,
    closedAt: null,
    mergedAt: null,
    headRefName: item.headRefName,
    headRefOid: item.headRefOid,
    author: { login: 'author' },
    assignees: { nodes: item.assignees.map((login) => ({ login })) },
    labels: { nodes: item.labels.map((name) => ({ name })) },
    blockedBy: { totalCount: 0, nodes: [] },
  }
}

export function createFakeGitHub({ viewer = 'viewer', items, routes }: { readonly viewer?: string; readonly items: readonly FakeItem[]; readonly routes?: FakeRoute }): FakeGitHub {
  const created: CreatedOnGitHub[] = []
  const held = new Map<number, HeldItem>(
    items.map((item) => {
      const kind = item.kind ?? 'issue'
      return [item.number, { number: item.number, kind, title: item.title ?? `item ${String(item.number)}`, state: item.state ?? 'OPEN', body: item.body ?? '', labels: [...(item.labels ?? [])], assignees: [...(item.assignees ?? [])], headRefName: item.headRefName ?? (kind === 'pull-request' ? `${String(item.number)}-branch` : ''), headRefOid: item.headRefOid ?? 'abc123', base: item.baseRefName ?? null, comments: [] }]
    }),
  )
  let readFailure: string | null = null
  let nextWriteFailure: string | null = null
  let commentFailure: string | null = null
  const failingWrites = new Map<number, string>()

  const need = (number: number): HeldItem => {
    const item = held.get(number)
    if (item === undefined) throw new Error(`fake GitHub holds no item #${String(number)}`)
    return item
  }

  const githubHttp: Platform['githubHttp'] = (request) => {
    if (readFailure !== null) {
      const message = readFailure
      readFailure = null
      return Promise.resolve<GitHubHttpResult>({ ok: false, kind: 'unknown', status: 500, body: '', message })
    }
    const sent = JSON.parse(request.body ?? '{}') as { query?: string; variables?: Record<string, unknown> }
    const routed = routes?.(request, { query: sent.query ?? '', variables: sent.variables ?? {} })
    if (routed !== undefined) return Promise.resolve(routed)
    const query = sent.query ?? ''
    const repository: Record<string, unknown> = {}
    for (const match of query.matchAll(/(\w+): issueOrPullRequest\(number: (\d+)\)/g)) {
      const found = held.get(Number(match[2]))
      repository[match[1] ?? ''] = found === undefined ? null : nodeOf(found)
    }
    if (Object.keys(repository).length === 0) throw new Error(`fake GitHub does not answer this query: ${query.slice(0, 80)}`)
    return Promise.resolve<GitHubHttpResult>({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data: { repository, viewer: { login: viewer } } }) })
  }

  const refs = new Map<string, string>()
  const moveAfterLookup = new Map<string, string>()
  const trees = new Map<string, Readonly<Record<string, string>>>()
  const commits = new Map<string, Readonly<Record<string, string>>>()
  const answered = (stdout: string): Promise<GhResult> => Promise.resolve({ ok: true, stdout: `${stdout}\n`, stderr: '' })
  const refused = (kind: 'http-not-found' | 'unknown', stderr: string): Promise<GhResult> => Promise.resolve({ ok: false, kind, stdout: '', stderr })

  const gitData = (argv: readonly string[]): Promise<GhResult> => {
    const flag = (name: string): string => argv[argv.indexOf(name) + 1] ?? ''
    const endpoint = decodeURIComponent(argv.find((arg) => arg.startsWith('repos/'))?.replace(/^repos\/[^/]+\/[^/]+\//, '') ?? '')
    if (!argv.includes('--input')) {
      const branch = endpoint.replace('git/ref/heads/', '')
      const tip = refs.get(branch)
      const moved = moveAfterLookup.get(branch)
      if (moved !== undefined) {
        refs.set(branch, moved)
        moveAfterLookup.delete(branch)
      }
      return tip === undefined ? refused('http-not-found', 'Not Found') : answered(tip)
    }
    const body = JSON.parse(readFileSync(flag('--input'), 'utf8')) as { tree: unknown; ref?: string; sha?: string }
    if (endpoint === 'git/trees') {
      const sha = `tree-${String(trees.size + 1)}`
      trees.set(sha, Object.fromEntries((body.tree as { path: string; content: string }[]).map((entry) => [entry.path, entry.content])))
      return answered(sha)
    }
    if (endpoint === 'git/commits') {
      const sha = `commit-${String(commits.size + 1)}`
      commits.set(sha, trees.get(body.tree as string) ?? {})
      return answered(sha)
    }
    const branch = body.ref?.replace('refs/heads/', '') ?? endpoint.replace('git/refs/heads/', '')
    if (body.ref !== undefined && refs.has(branch)) return refused('unknown', 'Reference already exists')
    refs.set(branch, body.sha ?? '')
    return answered(body.sha ?? '')
  }

  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    if (argv[0] === 'api') return gitData(argv)
    const [subcommand, verb, rawNumber, ...flags] = argv
    if (verb === 'create' && (subcommand === 'pr' || subcommand === 'release')) {
      const flag = (name: string): string => argv[argv.indexOf(name) + 1] ?? ''
      const bodyFile = flag(subcommand === 'pr' ? '--body-file' : '--notes-file')
      const text = readFileSync(bodyFile, 'utf8')
      created.push(subcommand === 'pr' ? { kind: 'pull-request', base: flag('--base'), head: flag('--head'), title: flag('--title'), body: text, assignee: flag('--assignee') || null } : { kind: 'release', tag: String(rawNumber), target: argv.includes('--verify-tag') ? null : flag('--target'), notes: text })
      return Promise.resolve({ ok: true, stdout: subcommand === 'pr' ? `https://github.com/o/r/pull/${String(1000 + created.length)}\n` : `https://github.com/o/r/releases/tag/${String(rawNumber)}\n`, stderr: '' })
    }
    if ((subcommand !== 'issue' && subcommand !== 'pr') || rawNumber === undefined) throw new Error(`fake GitHub does not answer gh ${argv.join(' ')}`)
    const failure = nextWriteFailure ?? failingWrites.get(Number(rawNumber)) ?? (verb === 'comment' ? commentFailure : null)
    nextWriteFailure = null
    if (failure !== null) return Promise.resolve<GhResult>({ ok: false, kind: 'unknown', stdout: '', stderr: failure })
    const item = need(Number(rawNumber))
    const values = (flag: string): string[] => flags.flatMap((value, index) => (flags[index - 1] === flag ? [value] : []))
    if (verb === 'comment') {
      item.comments.push(readFileSync(values('--body-file')[0] ?? '', 'utf8'))
    } else if (verb === 'edit' && flags.includes('--body-file')) {
      item.body = readFileSync(values('--body-file')[0] ?? '', 'utf8')
    } else if (verb === 'edit' && flags.includes('--base')) {
      item.base = values('--base')[0] ?? null
    } else if (verb === 'edit') {
      item.labels = [...item.labels.filter((name) => !values('--remove-label').includes(name)), ...values('--add-label').filter((name) => !item.labels.includes(name))]
      item.assignees = [...item.assignees.filter((login) => !values('--remove-assignee').includes(login)), ...values('--add-assignee')]
    } else {
      throw new Error(`fake GitHub does not answer gh ${argv.join(' ')}`)
    }
    return Promise.resolve({ ok: true, stdout: '', stderr: '' })
  }

  return {
    platform: { githubHttp, ghWrite, git: () => Promise.resolve(NOT_A_REPOSITORY) },
    created,
    refs,
    moveAfterLookup,
    filesAt: (branch) => commits.get(refs.get(branch) ?? '') ?? {},
    labels: (number) => need(number).labels,
    assignees: (number) => need(number).assignees,
    comments: (number) => need(number).comments,
    body: (number) => need(number).body,
    base: (number) => need(number).base,
    failNextRead: (message) => {
      readFailure = message
    },
    failComments: (stderr) => {
      commentFailure = stderr
    },
    failWrites: (number, stderr) => {
      if (number === null) nextWriteFailure = stderr
      else failingWrites.set(number, stderr)
    },
  }
}
