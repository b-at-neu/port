// A config change as a pull request: the commit through the Git Data API (the operator's checkout is never touched), then a pull request into integration. Never merges, force-updates a ref or deletes a branch.
import type { GitHubWriteContext } from '@/main/github/context'
import { splitRepo } from '@/main/github/writes/apply'
import { createCommit, createRef, createTree, refExists, run, withScratch, type TreeEntry } from '@/main/github/writes/git-data'
import type { ConfigChecksReport } from '@/types/config-checks'
import type { AllowWriteContext, ConfigPrResult } from '@/types/writes'

export interface ConfigPrRequest {
  readonly head: { readonly oid: string; readonly tree: string }
  readonly files: readonly { readonly path: string; readonly content: string | null }[]
  readonly branch: string
  readonly commitMessage: string
  readonly title: string
  readonly body: string
  readonly integration: string
}

/** The pull request body lines for a checks report; empty when nothing ran. */
export function checksLines(report: ConfigChecksReport, integration: string): string[] {
  switch (report.kind) {
    case 'none':
      return []
    case 'passed':
      return ["port ran this repository's checks with these files in place, and they pass."]
    case 'skipped':
      return [`port couldn't run this repository's checks before committing (${report.reason}), so these files are exactly as port generated them.`]
    case 'failing': {
      const suffix = { failed: '', 'timed-out': ' (timed out)', 'not-run': ' (not run: time limit reached)' } as const
      const named = report.checks.map((check) => `\`${check.run}\`${suffix[check.outcome]}`)
      return [`These checks still fail with these files in place: ${named.join(', ')}. They may already fail on \`${integration}\`; this pull request only changes port's files.`]
    }
  }
}

function numberOf(url: string): number | null {
  const match = /\/pull\/(\d+)\s*$/.exec(url.trim())
  return match?.[1] === undefined ? null : Number(match[1])
}

/** Every argv that runs is appended to `calls`, so the caller can audit the last one. */
export async function commitAndOpenPr(ctx: GitHubWriteContext, request: AllowWriteContext, params: ConfigPrRequest, calls: string[][]): Promise<ConfigPrResult> {
  const { branch } = params
  const entries = params.files.map((file): TreeEntry => (file.content === null ? { path: file.path, mode: '100644', type: 'blob', sha: null } : { path: file.path, mode: '100644', type: 'blob', content: file.content }))
  const tree = await createTree(ctx, request, params.head.tree, entries, calls)
  if (!tree.ok) return { ok: false, step: 'commit', message: tree.stderr }
  const commit = await createCommit(ctx, request, { message: params.commitMessage, tree: tree.stdout, parents: [params.head.oid] }, calls)
  if (!commit.ok) return { ok: false, step: 'commit', message: commit.stderr }
  const ref = await createRef(ctx, request, branch, commit.stdout, calls)
  if (!ref.ok) return { ok: false, step: 'commit', message: refExists(ref.stderr) ? `The branch ${branch} already exists without an open pull request. Delete it, then try again.` : ref.stderr }

  const login = await ctx.operatorLogin()
  if (!login.ok) return { ok: false, step: 'pr', message: login.message }
  const repo = splitRepo(request.repo)
  const created = await withScratch(request, 'pr', params.body, (path) => {
    const argv = ['pr', 'create', '--repo', request.repo, '--base', params.integration, '--head', branch, '--title', params.title, '--body-file', path, '--assignee', login.login]
    calls.push(argv)
    return run(ctx, repo, argv)
  })
  if (!created.ok) return { ok: false, step: 'pr', message: created.stderr }
  const url = created.stdout.trim().split('\n').pop() ?? ''
  const number = numberOf(url)
  return number === null ? { ok: false, step: 'pr', message: `gh didn't return a pull request URL: ${url}` } : { ok: true, number, url }
}
