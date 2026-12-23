// The one write path of the analyze flow, run only after the operator approved the proposal: validate, diff against the integration head, write the worktree, commit and open the pull request. Every failure is a tool-result text for the agent to relay; nothing throws.
import type { AppContext } from '@/main/app/context'
import type { FlowRun } from '@/main/features/flow/definitions'
import { readAdoptBase } from '@/main/github/adopt-base'
import { commitAndOpenPr } from '@/main/github/writes/config-pr'
import { appendAudit } from '@/main/github/writes/audit'
import { pathOps } from '@/main/platform/paths'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { DocKind, ProposedDocument } from '@/types/analyze'
import type { AnalyzeAuditEntry } from '@/types/writes'
import { docTargets, isSafeDocPath, stripTiers } from '@/utils/analyze/documents'
import { commitMessage, prBody, prTitle, withDocs } from '@/utils/analyze/pr'

export type AnalyzeWriteContext = Pick<AppContext, 'repos' | 'git' | 'fs' | 'githubHttp' | 'ghWrite' | 'clock' | 'info' | 'paths' | 'operatorLogin'>

export interface ProposeInput {
  readonly documents: readonly ProposedDocument[]
  readonly report: string
}

async function textInHead(ctx: AnalyzeWriteContext, cwd: string, path: string): Promise<string | null> {
  const shown = await ctx.git(['show', `HEAD:${path}`], cwd)
  return shown.ok ? shown.stdout : null
}

export async function currentBranch(ctx: Pick<AppContext, 'git'>, cwd: string): Promise<string | null> {
  const result = await ctx.git(['branch', '--show-current'], cwd)
  const name = result.ok ? result.stdout.trim() : ''
  return name === '' ? null : name
}

/** Returns the text the agent relays: the opened pull request, or why nothing was opened. */
export async function writeDocuments(ctx: AnalyzeWriteContext, run: FlowRun, input: ProposeInput): Promise<string> {
  const { entry, cwd } = run
  const targets = docTargets(entry.config.docs)
  const kinds = input.documents.map((document) => document.kind)
  if (new Set(kinds).size !== kinds.length) return 'Each document kind may appear once.'
  for (const document of input.documents) {
    if (document.path !== targets[document.kind]) return `Path ${document.path} isn't an analyze document target.`
    if (!isSafeDocPath(document.path)) return `${document.path} isn't a safe document path.`
  }

  const documents = input.documents.map((document) => ({ ...document, content: stripTiers(document.content) }))
  const { integration } = entry.config.branches
  const branch = await currentBranch(ctx, cwd)
  if (branch === null) return "Couldn't read this session's branch."

  const base = await readAdoptBase(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, integration, paths: [...documents.map((document) => document.path), CONFIG_PATH], branch })
  if (!base.ok) return `Couldn't read \`${integration}\`: ${base.message}.`

  for (const document of documents) {
    if ((base.texts[document.path] ?? null) !== (await textInHead(ctx, cwd, document.path))) return `\`${document.path}\` changed on \`${integration}\` since analyze started. Start a new analyze run.`
  }

  const configText = base.texts[CONFIG_PATH] ?? null
  if (configText === null) return `\`${CONFIG_PATH}\` isn't on \`${integration}\`.`
  const engineering = documents.find((document) => document.kind === 'engineering')
  const design = documents.find((document) => document.kind === 'design')
  const patched = withDocs(configText, { engineering: engineering?.path ?? targets.engineering, design: design?.path ?? null })
  if (!patched.ok) return `Couldn't read \`${CONFIG_PATH}\`: ${patched.message}.`

  const changedDocs = documents.filter((document) => document.content !== (base.texts[document.path] ?? null))
  const files = [...changedDocs.map((document) => ({ path: document.path, content: document.content })), ...(patched.text !== configText ? [{ path: CONFIG_PATH, content: patched.text }] : [])]
  if (changedDocs.length === 0 && files.length === 0) return 'No changes from the current documents; nothing written and no PR opened.'

  if (base.openPr !== null) return `PR #${String(base.openPr.number)} is already open for this run: ${base.openPr.url}`

  for (const file of files) {
    const target = pathOps.join(cwd, file.path)
    const dir = await ctx.fs.ensureDir(pathOps.dirname(target))
    const written = dir.ok ? await ctx.fs.writeText(target, file.content) : dir
    if (!written.ok) return `Couldn't write ${file.path}: ${written.message}`
  }

  const rerun = changedDocs.every((document) => base.texts[document.path] !== null && base.texts[document.path] !== undefined)
  const changedKinds: DocKind[] = changedDocs.length > 0 ? changedDocs.map((document) => document.kind) : kinds
  const calls: string[][] = []
  const opened = await commitAndOpenPr(
    ctx,
    { repo: entry.config.repo, repoId: entry.id, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files, branch, commitMessage: commitMessage(rerun), title: prTitle(changedKinds, rerun), body: prBody(input.report), integration },
    calls,
  )

  const audit: AnalyzeAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: entry.config.repo,
    repoId: entry.id,
    action: 'analyze-pr',
    branch,
    number: opened.ok ? opened.number : null,
    paths: files.map((file) => file.path),
    call: calls.at(-1) ?? null,
    result: opened.ok ? 'opened' : 'failed',
    failure: opened.ok ? null : opened.message,
  }
  await appendAudit(ctx.paths.userData, audit)
  return opened.ok ? `Opened PR #${String(opened.number)}: ${opened.url}` : `Couldn't open the PR: ${opened.step} failed — ${opened.message}`
}
