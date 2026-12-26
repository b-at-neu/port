// GitHub's git data API over a real bare repository, so a pushed tree and commit are the ones git itself would build.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Platform } from '@/main/platform'
import type { GhResult } from '@/types/platform'

export interface FakeGitData {
  readonly ghWrite: Platform['ghWrite']
  /** While set, every ref create or move fails with it. */
  refuseRefs: string | null
  /** While set, a ref move is applied but its response is lost. */
  dropRefResponses: boolean
}

interface Body {
  readonly content?: string
  readonly base_tree?: string
  readonly tree?: unknown
  readonly message?: string
  readonly parents?: readonly string[]
  readonly ref?: string
  readonly sha?: string
  readonly force?: boolean
}

interface Entry {
  readonly path: string
  readonly mode: string
  readonly content?: string
  readonly sha?: string | null
}

const NO_OBJECT = '0'.repeat(40)

export function createFakeGitData(bare: string, env: NodeJS.ProcessEnv): FakeGitData {
  const git = (args: readonly string[], input?: string | Buffer, extra: NodeJS.ProcessEnv = {}): string =>
    execFileSync('git', args, { cwd: bare, env: { ...env, ...extra }, input, stdio: ['pipe', 'pipe', 'pipe'] }).toString('utf8').trim()
  const hash = (content: string | Buffer): string => git(['hash-object', '-w', '--stdin'], content)
  const tipOf = (branch: string): string | null => {
    try {
      return git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
    } catch {
      return null
    }
  }

  function tree(body: Body): string {
    const index = { GIT_INDEX_FILE: join(mkdtempSync(join(tmpdir(), 'port-fake-index-')), 'index') }
    git(['read-tree', ...(body.base_tree === undefined ? ['--empty'] : [body.base_tree])], undefined, index)
    const lines = (body.tree as readonly Entry[]).map((entry) => {
      if (entry.sha === null) return `0 ${NO_OBJECT}\t${entry.path}\0`
      return `${entry.mode} ${entry.sha ?? hash(entry.content ?? '')}\t${entry.path}\0`
    })
    git(['update-index', '-z', '--index-info'], lines.join(''), index)
    return git(['write-tree', '--missing-ok'], undefined, index)
  }

  const commit = (body: Body): string =>
    git(['commit-tree', String(body.tree), ...(body.parents ?? []).flatMap((parent) => ['-p', parent]), '-F', '-'], body.message, {
      GIT_AUTHOR_NAME: 'port-agent[bot]',
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'GitHub',
      GIT_COMMITTER_EMAIL: 'noreply@example.com',
    })

  const ok = (stdout: string): GhResult => ({ ok: true, stdout: `${stdout}\n`, stderr: '' })
  const failed = (stderr: string, kind: 'http-not-found' | 'unknown' = 'unknown'): GhResult => ({ ok: false, kind, stdout: '', stderr })

  function answer(argv: readonly string[]): GhResult {
    const endpoint = decodeURIComponent(argv.find((arg) => arg.startsWith('repos/'))?.replace(/^repos\/[^/]+\/[^/]+\//, '') ?? '')
    const input = argv.indexOf('--input')
    if (input === -1) {
      const tip = tipOf(endpoint.replace('git/ref/heads/', ''))
      return tip === null ? failed('Not Found', 'http-not-found') : ok(tip)
    }
    const body = JSON.parse(readFileSync(argv[input + 1] ?? '', 'utf8')) as Body
    if (endpoint === 'git/blobs') return ok(hash(Buffer.from(body.content ?? '', 'base64')))
    if (endpoint === 'git/trees') return ok(tree(body))
    if (endpoint === 'git/commits') return ok(commit(body))
    if (fake.refuseRefs !== null) return failed(fake.refuseRefs)
    const create = body.ref !== undefined
    const branch = body.ref?.replace('refs/heads/', '') ?? endpoint.replace('git/refs/heads/', '')
    const tip = tipOf(branch)
    const sha = body.sha ?? ''
    if (create && tip !== null) return failed('Reference already exists')
    if (!create && body.force !== true && tip !== null && git(['merge-base', tip, sha]) !== tip) return failed('Update is not a fast forward')
    git(['update-ref', `refs/heads/${branch}`, sha])
    return fake.dropRefResponses ? failed('timeout') : ok(sha)
  }

  const fake: FakeGitData = {
    refuseRefs: null,
    dropRefResponses: false,
    ghWrite: (_repo, argv) => Promise.resolve(answer(argv)),
  }
  return fake
}
