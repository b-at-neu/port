// A config change as a pull request: the commit through the Git Data API (the operator's checkout is never touched), then a pull request into integration. Never merges, force-updates a ref or deletes a branch.
import { randomUUID } from 'node:crypto'
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { splitRepo } from '@/main/github/writes/apply'
import { pathOps } from '@/main/platform/paths'
import { removeFile, writeTextFile } from '@/main/platform/files'
import type { GitHubRepoRef } from '@/types/github'
import type { ConfigChecksReport } from '@/types/config-checks'
import type { AllowWriteContext, ConfigPrResult } from '@/types/writes'

export type Step = { readonly ok: true; readonly stdout: string } | { readonly ok: false; readonly stderr: string }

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

export async function withScratch(request: AllowWriteContext, name: string, text: string, use: (path: string) => Promise<Step>): Promise<Step> {
  const path = pathOps.join(request.scratchDir, `config-${name}-${randomUUID()}.txt`)
  const written = await writeTextFile(path, text)
  if (!written.ok) return { ok: false, stderr: written.message }
  try {
    return await use(path)
  } finally {
    await removeFile(path)
  }
}

export async function run(ctx: GitHubWriteContext, repo: GitHubRepoRef, argv: readonly string[]): Promise<Step> {
  const result = await ctx.ghWrite(repo, argv)
  return result.ok ? { ok: true, stdout: result.stdout } : { ok: false, stderr: describe(result) }
}

async function postJson(ctx: GitHubWriteContext, request: AllowWriteContext, endpoint: string, body: unknown, calls: string[][]): Promise<Step> {
  const repo = splitRepo(request.repo)
  return withScratch(request, endpoint.replace('/', '-'), JSON.stringify(body), (path) => {
    const argv = ['api', '--method', 'POST', `repos/${request.repo}/${endpoint}`, '--input', path, '--jq', '.sha']
    calls.push(argv)
    return run(ctx, repo, argv)
  })
}

function numberOf(url: string): number | null {
  const match = /\/pull\/(\d+)\s*$/.exec(url.trim())
  return match?.[1] === undefined ? null : Number(match[1])
}

/** Every argv that runs is appended to `calls`, so the caller can audit the last one. */
export async function commitAndOpenPr(ctx: GitHubWriteContext, request: AllowWriteContext, params: ConfigPrRequest, calls: string[][]): Promise<ConfigPrResult> {
  const { branch } = params
  const entries = params.files.map((file) => (file.content === null ? { path: file.path, mode: '100644', type: 'blob', sha: null } : { path: file.path, mode: '100644', type: 'blob', content: file.content }))
  const tree = await postJson(ctx, request, 'git/trees', { base_tree: params.head.tree, tree: entries }, calls)
  if (!tree.ok) return { ok: false, step: 'commit', message: tree.stderr }
  const commit = await postJson(ctx, request, 'git/commits', { message: params.commitMessage, tree: tree.stdout.trim(), parents: [params.head.oid] }, calls)
  if (!commit.ok) return { ok: false, step: 'commit', message: commit.stderr }
  const ref = await postJson(ctx, request, 'git/refs', { ref: `refs/heads/${branch}`, sha: commit.stdout.trim() }, calls)
  if (!ref.ok) {
    const exists = /reference already exists/i.test(ref.stderr)
    return { ok: false, step: 'commit', message: exists ? `The branch ${branch} already exists without an open pull request. Delete it, then try again.` : ref.stderr }
  }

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
