// A stage session's push, from a real checkout to a real origin: what the branch and the checkout hold afterwards.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pushSessionBranch } from '@/main/app/session-push'
import type { PushRequest } from '@/types/push'
import type { RepoId } from '@/utils/repos'
import { createFakeGitData } from '../support/fake-git-data'
import { createFakePlatform } from '../support/fake-platform'
import { readyEntry } from '../support/repo-config'

const BRANCH = '7-feature'

function rig() {
  const dir = mkdtempSync(join(tmpdir(), 'port-push-'))
  const origin = join(dir, 'origin.git')
  const work = join(dir, 'work')
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' }
  const gitIn = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8').trim()
  const clone = (path: string): void => {
    gitIn(dir, 'clone', '--quiet', origin, path)
    for (const [key, value] of [['user.name', 'dev'], ['user.email', 'dev@example.com'], ['core.autocrlf', 'false']]) gitIn(path, 'config', key ?? '', value ?? '')
  }
  const commitIn = (cwd: string, file: string, content: string | Buffer, message = `add ${file}`): void => {
    writeFileSync(join(cwd, file), content)
    gitIn(cwd, 'add', '-A')
    gitIn(cwd, 'commit', '--quiet', '-m', message)
  }

  gitIn(dir, 'init', '--quiet', '--bare', '--initial-branch=dev', origin)
  clone(work)
  gitIn(work, 'checkout', '--quiet', '-b', 'dev')
  commitIn(work, 'shared.txt', 'base\n')
  gitIn(work, 'push', '--quiet', 'origin', 'dev')
  gitIn(work, 'checkout', '--quiet', '--detach')

  const github = createFakeGitData(origin, env)
  const userData = mkdtempSync(join(dir, 'data-'))
  const ctx = {
    ghWrite: github.ghWrite,
    clock: createFakePlatform().clock,
    paths: { userData, temp: userData, logs: userData },
    repos: { list: () => Promise.resolve({ ok: true as const, repositories: [readyEntry()] }) },
  }
  const push = (branch = BRANCH, request: Partial<PushRequest> = {}) => pushSessionBranch(ctx, { cwd: work, repoId: 'repo-a' as RepoId, env, branch, ...request })
  const audit = (): unknown[] => readFileSync(join(userData, 'writes.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as unknown)
  return {
    dir,
    origin,
    work,
    github,
    push,
    audit,
    clone,
    commitIn,
    git: (...args: string[]) => gitIn(work, ...args),
    gitIn,
    tip: (branch = BRANCH) => gitIn(origin, 'rev-parse', `refs/heads/${branch}`),
  }
}

// Every case spawns dozens of real git processes, which a loaded Windows machine runs slowly.
describe('pushing a session branch', { timeout: 30_000 }, () => {
  it('replays every local commit onto a new branch and moves the checkout onto the copies', async () => {
    const app = rig()
    app.commitIn(app.work, 'logo.bin', Buffer.from([0, 255, 254, 1]))
    app.commitIn(app.work, 'run.sh', 'echo hi\n')
    app.git('update-index', '--chmod=+x', 'run.sh')
    app.git('commit', '--quiet', '-m', 'make it executable')
    app.git('rm', '--quiet', 'shared.txt')
    app.git('commit', '--quiet', '-m', 'drop the shared file\n\nwith a body')
    app.git('commit', '--quiet', '--allow-empty', '-m', 'empty')
    const local = { sha: app.git('rev-parse', 'HEAD'), tree: app.git('rev-parse', 'HEAD^{tree}'), log: app.git('log', '--format=%B', 'origin/dev..HEAD') }

    const result = await app.push(`refs/heads/${BRANCH}`)

    expect(result).toEqual({ kind: 'pushed', branch: BRANCH, sha: app.tip(), commits: 5, forced: false })
    expect(app.git('rev-parse', 'HEAD')).toBe(app.tip())
    expect(app.tip()).not.toBe(local.sha)
    expect(app.git('rev-parse', 'HEAD^{tree}')).toBe(local.tree)
    expect(app.git('log', '--format=%B', 'origin/dev..HEAD')).toBe(local.log)
    expect(app.audit()).toMatchObject([{ action: 'branch-push', branch: BRANCH, sha: app.tip(), commits: 5, forced: false, result: 'applied' }])
  })

  it('replays a merge with both of its parents', async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    const first = app.git('rev-parse', 'HEAD')
    app.git('checkout', '--quiet', '--detach', 'origin/dev')
    app.commitIn(app.work, 'two.txt', '2\n')
    app.git('merge', '--quiet', '--no-ff', '-m', 'merge', first)
    const tree = app.git('rev-parse', 'HEAD^{tree}')

    expect(await app.push()).toMatchObject({ kind: 'pushed', commits: 3 })
    expect(app.git('rev-parse', 'HEAD^{tree}')).toBe(tree)
    expect(app.git('rev-list', '--parents', '-n', '1', 'HEAD').split(' ')).toHaveLength(3)
  })

  it('adds only the new commits on the next push, then finds nothing left to send', async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    await app.push()
    const before = app.tip()
    app.commitIn(app.work, 'two.txt', '2\n')

    expect(await app.push()).toMatchObject({ kind: 'pushed', commits: 1, forced: false })
    expect(app.git('rev-parse', 'HEAD^')).toBe(before)
    expect(await app.push()).toEqual({ kind: 'up-to-date', branch: BRANCH, sha: app.tip() })
  })

  it('replaces the history of a branch this worktree rebased', async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    await app.push()
    const other = join(app.dir, 'other')
    app.clone(other)
    app.commitIn(other, 'moved.txt', 'dev moved\n')
    app.gitIn(other, 'push', '--quiet', 'origin', 'dev')
    app.git('fetch', '--quiet', 'origin')
    app.git('rebase', '--quiet', 'origin/dev')

    expect(await app.push()).toMatchObject({ kind: 'pushed', commits: 1, forced: true })
    expect(app.git('rev-parse', 'HEAD')).toBe(app.tip())
    expect(app.git('rev-parse', 'HEAD^')).toBe(app.tip('dev'))
  })

  it("keeps someone else's commit on a branch that moved", async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    await app.push()
    const other = join(app.dir, 'other')
    app.clone(other)
    app.gitIn(other, 'checkout', '--quiet', BRANCH)
    app.commitIn(other, 'theirs.txt', 'theirs\n')
    app.gitIn(other, 'push', '--quiet', 'origin', BRANCH)
    const theirs = app.tip()
    app.commitIn(app.work, 'two.txt', '2\n')
    const local = app.git('rev-parse', 'HEAD')

    expect(await app.push()).toEqual({ kind: 'refused', reason: 'branch-moved', branch: BRANCH })
    expect(app.tip()).toBe(theirs)
    expect(app.git('rev-parse', 'HEAD')).toBe(local)
  })

  /** Pushes `mine`, lets another clone add a commit, then commits locally on top of `mine`. */
  async function movedBranch(file = 'theirs.txt', unpushed = true) {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    await app.push()
    const other = join(app.dir, 'other')
    app.clone(other)
    app.gitIn(other, 'checkout', '--quiet', BRANCH)
    app.commitIn(other, file, 'theirs\n')
    app.gitIn(other, 'push', '--quiet', 'origin', BRANCH)
    if (unpushed) app.commitIn(app.work, 'two.txt', 'mine\n')
    app.git('fetch', '--quiet', 'origin')
    return { app, theirs: app.tip() }
  }

  it.each([
    {
      case: 'a rebase onto it that was aborted',
      file: 'two.txt',
      visit: (app: ReturnType<typeof rig>) => {
        expect(() => app.git('rebase', `origin/${BRANCH}`)).toThrow()
        app.git('rebase', '--abort')
      },
    },
    {
      case: 'a checkout to look at it',
      file: 'theirs.txt',
      visit: (app: ReturnType<typeof rig>) => {
        app.git('checkout', '--quiet', `origin/${BRANCH}`)
        app.git('checkout', '--quiet', '-')
      },
    },
    {
      case: 'a reset onto it that was undone',
      file: 'theirs.txt',
      visit: (app: ReturnType<typeof rig>) => {
        app.git('reset', '--quiet', '--hard', `origin/${BRANCH}`)
        app.git('reset', '--quiet', '--hard', 'ORIG_HEAD')
      },
    },
    {
      case: 'a reset onto it that was undone with nothing unpushed',
      file: 'theirs.txt',
      unpushed: false,
      visit: (app: ReturnType<typeof rig>) => {
        app.git('reset', '--quiet', '--hard', `origin/${BRANCH}`)
        app.git('reset', '--quiet', '--hard', 'ORIG_HEAD')
        app.commitIn(app.work, 'two.txt', 'mine\n')
      },
    },
  ])("keeps someone else's commit after $case", async ({ file, unpushed, visit }) => {
    const { app, theirs } = await movedBranch(file, unpushed)
    visit(app)

    expect(await app.push()).toMatchObject({ kind: 'refused', reason: 'branch-moved' })
    expect(app.tip()).toBe(theirs)
  })

  it.each([
    {
      case: 'rebased from a checkout of it',
      rewrite: (app: ReturnType<typeof rig>) => {
        app.git('rebase', '--quiet', '--force-rebase', 'origin/dev')
      },
    },
    {
      case: 'squashed',
      rewrite: (app: ReturnType<typeof rig>) => {
        app.git('reset', '--quiet', '--soft', 'origin/dev')
        app.git('commit', '--quiet', '-m', 'one commit')
      },
    },
    {
      case: 'amended, then left and returned to',
      rewrite: (app: ReturnType<typeof rig>) => {
        app.git('commit', '--quiet', '--amend', '-m', 'reworded')
        const amended = app.git('rev-parse', 'HEAD')
        app.git('checkout', '--quiet', 'origin/dev')
        app.git('checkout', '--quiet', amended)
      },
    },
  ])('replaces a branch tip this worktree $case', async ({ rewrite }) => {
    const { app } = await movedBranch()
    app.git('checkout', '--quiet', '--detach', `origin/${BRANCH}`)
    rewrite(app)

    expect(await app.push()).toMatchObject({ kind: 'pushed', forced: true })
  })

  it('counts a move GitHub applied but never answered as pushed', async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    app.github.dropRefResponses = true

    expect(await app.push()).toMatchObject({ kind: 'pushed', commits: 1 })
    expect(app.git('rev-parse', 'HEAD')).toBe(app.tip())
    expect(app.audit()).toMatchObject([{ sha: app.tip(), result: 'applied' }])
  })

  it('leaves the branch and the checkout alone when GitHub refuses the move', async () => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    const local = app.git('rev-parse', 'HEAD')
    app.github.refuseRefs = 'Repository rule violations found'

    expect(await app.push()).toEqual({ kind: 'failed', branch: BRANCH, message: expect.stringContaining('Repository rule violations') as string })
    expect(() => app.tip()).toThrow()
    expect(app.git('rev-parse', 'HEAD')).toBe(local)
    expect(app.audit()).toMatchObject([{ action: 'branch-push', sha: null, result: 'failed' }])
  })

  it.each([
    { case: 'the integration branch', branch: 'dev', reason: 'protected' },
    { case: 'the production branch', branch: 'refs/heads/main', reason: 'protected' },
    { case: 'a name git rejects', branch: 'a..b', reason: 'invalid-branch' },
    { case: 'a session with no repository', branch: BRANCH, repoId: null, reason: 'unregistered' },
  ])('refuses $case', async ({ branch, repoId, reason }) => {
    const app = rig()
    app.commitIn(app.work, 'one.txt', '1\n')
    const dev = app.tip('dev')

    expect(await app.push(branch, repoId === null ? { repoId } : {})).toMatchObject({ kind: 'refused', reason })
    expect(app.tip('dev')).toBe(dev)
  })

  it('refuses while a rebase is stopped on a conflict', async () => {
    const app = rig()
    app.commitIn(app.work, 'shared.txt', 'mine\n')
    const mine = app.git('rev-parse', 'HEAD')
    app.git('checkout', '--quiet', '--detach', 'origin/dev')
    app.commitIn(app.work, 'shared.txt', 'theirs\n')
    const theirs = app.git('rev-parse', 'HEAD')
    expect(() => app.git('rebase', theirs, mine)).toThrow()

    expect(await app.push()).toMatchObject({ kind: 'refused', reason: 'rebase-in-progress' })
  })
})
