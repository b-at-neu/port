// Creating and editing an issue through `gh`. The body always goes through a scratch file, deleted in a `finally`.
import { randomUUID } from 'node:crypto'
import { hostFs } from '@/main/platform'
import { removeFile, writeTextFile } from '@/main/platform/files'
import { pathOps } from '@/main/platform/paths'
import type { GitHubWriteContext } from '@/main/github/context'
import { describeGhFailure } from '@/main/github/writes/apply'
import type { GitHubRepoRef } from '@/types/github'
import { auditedTicketWrite } from '@/main/github/writes/ticket-audit'
import type { CreateTicketParams, TicketWriteResult, UpdateTicketParams, VendorTicketWrite } from '@/types/ticket-writes'

/** What a number is on GitHub, where issues and pull requests share one number space. `null` is no such item. */
export type IssueKindRead = { readonly ok: true; readonly kind: 'issue' | 'pull-request' | null } | { readonly ok: false; readonly message: string }

const CREATED_URL = /\/issues\/(\d+)$/

const bytesOf = (text: string | null): number | null => (text === null ? null : Buffer.byteLength(text, 'utf8'))

/** Runs `argvFor` with the body in a scratch file; the file is gone by the time this returns. */
async function withBodyFile(ctx: GitHubWriteContext, repo: GitHubRepoRef, params: { readonly scratchDir: string; readonly body: string }, argvFor: (path: string) => readonly string[]): Promise<{ readonly argv: readonly string[]; readonly result: Awaited<ReturnType<GitHubWriteContext['ghWrite']>> } | { readonly message: string }> {
  const path = pathOps.join(params.scratchDir, `write-ticket-${randomUUID()}.md`)
  const written = await writeTextFile(path, params.body)
  if (!written.ok) return { message: written.message }
  try {
    const argv = argvFor(path)
    return { argv, result: await ctx.ghWrite(repo, argv) }
  } finally {
    await removeFile(path)
  }
}

const ctxOf = (ctx: GitHubWriteContext) => ({ git: ctx.git, fs: hostFs, clock: ctx.clock })

export function createIssue(ctx: GitHubWriteContext, params: CreateTicketParams): Promise<TicketWriteResult> {
  const { target, title, body } = params
  const repo = `${target.repo.owner}/${target.repo.name}`
  const base = { repo, repoId: target.repoId, action: 'ticket-create', number: null, related: null, bodyBytes: bytesOf(body), titleChanged: true } as const
  return auditedTicketWrite(ctxOf(ctx), { repoRoot: target.repoRoot, auditDir: target.auditDir, prefix: '#' }, base, async (): Promise<VendorTicketWrite> => {
    if (title.trim() === '') return { result: { ok: false, kind: 'invalid', message: 'a ticket needs a title' }, call: null }
    const login = params.assignSelf === true ? await ctx.operatorLogin() : null
    if (login !== null && !login.ok) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: login.message }, call: null }
    const assignee = login === null ? [] : ['--assignee', login.login]
    const sent = await withBodyFile(ctx, target.repo, { scratchDir: target.scratchDir, body }, (path) => ['issue', 'create', '--repo', repo, '--title', title, '--body-file', path, ...assignee])
    if ('message' in sent) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: sent.message }, call: null }
    if (!sent.result.ok) return { result: { ok: false, kind: 'failed', classification: sent.result.kind, message: describeGhFailure(sent.result) }, call: sent.argv }
    const last = sent.result.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '').at(-1) ?? ''
    const url = last.split(/\s+/).at(-1) ?? ''
    const match = CREATED_URL.exec(url)
    if (match?.[1] === undefined) return { result: { ok: false, kind: 'may-exist', message: "gh exited 0 but printed no issue URL, so the new ticket's key could not be read" }, call: sent.argv }
    return { result: { ok: true, number: Number(match[1]), url }, call: sent.argv }
  })
}

/** `readKind` is the same-moment check that the number is an issue: an edit never touches a pull request. */
export function updateIssue(ctx: GitHubWriteContext, readKind: (number: number) => Promise<IssueKindRead>, params: UpdateTicketParams): Promise<TicketWriteResult> {
  const { target, number, title, body } = params
  const repo = `${target.repo.owner}/${target.repo.name}`
  const base = { repo, repoId: target.repoId, action: 'ticket-update', number, related: null, bodyBytes: bytesOf(body), titleChanged: title !== null } as const
  return auditedTicketWrite(ctxOf(ctx), { repoRoot: target.repoRoot, auditDir: target.auditDir, prefix: '#' }, base, async (): Promise<VendorTicketWrite> => {
    if (title === null && body === null) return { result: { ok: false, kind: 'invalid', message: 'an update needs a title or a body' }, call: null }
    if (title !== null && title.trim() === '') return { result: { ok: false, kind: 'invalid', message: 'a ticket needs a title' }, call: null }
    const kind = await readKind(number)
    if (!kind.ok) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: kind.message }, call: null }
    if (kind.kind === null) return { result: { ok: false, kind: 'not-found', number }, call: null }
    if (kind.kind === 'pull-request') return { result: { ok: false, kind: 'invalid', message: `#${String(number)} is a pull request; a ticket write never edits one` }, call: null }
    const head = ['issue', 'edit', String(number), '--repo', repo, ...(title === null ? [] : ['--title', title])]
    if (body === null) {
      const result = await ctx.ghWrite(target.repo, head)
      if (!result.ok) return { result: { ok: false, kind: 'failed', classification: result.kind, message: describeGhFailure(result) }, call: head }
      return { result: { ok: true, number, url: null }, call: head }
    }
    const sent = await withBodyFile(ctx, target.repo, { scratchDir: target.scratchDir, body }, (path) => [...head, '--body-file', path])
    if ('message' in sent) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: sent.message }, call: null }
    if (!sent.result.ok) return { result: { ok: false, kind: 'failed', classification: sent.result.kind, message: describeGhFailure(sent.result) }, call: sent.argv }
    return { result: { ok: true, number, url: null }, call: sent.argv }
  })
}
