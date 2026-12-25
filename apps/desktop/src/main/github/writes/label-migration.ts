// Applies the label migration's operations through the write adapter, one audit entry per call. Never removes a label from an item and never deletes a label outside a `delete` op.
import type { GitHubWriteContext } from '@/main/github/context'
import { describe } from '@/main/github/release'
import { appendAudit } from '@/main/github/writes/audit'
import { splitRepo } from '@/main/github/writes/apply'
import { buildCommand } from '@/main/github/writes/command'
import type { LabelAdd, LabelChange, LabelMigrationTally } from '@/types/label-migration'
import type { LabelMigrationAuditEntry } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

export type LabelOp = LabelChange | { readonly kind: 'add'; readonly item: LabelAdd }

export interface LabelOpsRequest {
  readonly repo: string
  readonly repoId: RepoId
  readonly auditDir: string
}

export type LabelOpsOutcome =
  | { readonly ok: true; readonly tally: LabelMigrationTally }
  | { readonly ok: false; readonly op: LabelOp['kind']; readonly message: string; readonly tally: LabelMigrationTally }

export const EMPTY_TALLY: LabelMigrationTally = { renamed: 0, created: 0, recoloured: 0, itemsUpdated: 0, deleted: 0 }

function argvOf(op: LabelOp, repo: string): readonly string[] {
  switch (op.kind) {
    case 'rename':
      return ['label', 'edit', op.from, '--repo', repo, '--name', op.to, ...(op.color === null ? [] : ['--color', op.color])]
    case 'create':
      return ['label', 'create', op.name, '--repo', repo, '--color', op.color, '--description', op.description]
    case 'recolour':
      return ['label', 'edit', op.name, '--repo', repo, '--color', op.to]
    case 'delete':
      return ['label', 'delete', op.name, '--repo', repo, '--yes']
    case 'add':
      return buildCommand({ kind: op.item.kind, number: op.item.number, repo, addNames: op.item.names, removeNames: [], addAssignees: [], removeAssignees: [] })
  }
}

function targetOf(op: LabelOp): string {
  switch (op.kind) {
    case 'rename':
      return `${op.from} to ${op.to}`
    case 'add':
      return `#${String(op.item.number)}`
    default:
      return op.name
  }
}

function counted(tally: LabelMigrationTally, op: LabelOp): LabelMigrationTally {
  switch (op.kind) {
    case 'rename':
      return { ...tally, renamed: tally.renamed + 1 }
    case 'create':
      return { ...tally, created: tally.created + 1 }
    case 'recolour':
      return { ...tally, recoloured: tally.recoloured + 1 }
    case 'add':
      return { ...tally, itemsUpdated: tally.itemsUpdated + 1 }
    case 'delete':
      return { ...tally, deleted: tally.deleted + 1 }
  }
}

/** Runs the operations in order and stops at the first failure. A create that finds the label already there counts as applied: something else made it between the read and the write. */
export async function applyLabelOps(ctx: GitHubWriteContext, request: LabelOpsRequest, ops: readonly LabelOp[]): Promise<LabelOpsOutcome> {
  let tally = EMPTY_TALLY
  for (const op of ops) {
    const argv = argvOf(op, request.repo)
    const result = await ctx.ghWrite(splitRepo(request.repo), argv)
    const message = result.ok ? null : describe(result)
    const applied = result.ok || (op.kind === 'create' && message !== null && /already exists/i.test(message))
    const entry: LabelMigrationAuditEntry = {
      at: ctx.clock.now().toISOString(),
      repo: request.repo,
      repoId: request.repoId,
      action: 'label-migrate',
      op: op.kind,
      target: targetOf(op),
      call: argv,
      result: applied ? 'applied' : 'failed',
      failure: applied ? null : message,
    }
    await appendAudit(request.auditDir, entry)
    if (!applied) return { ok: false, op: op.kind, message: message ?? 'the call failed', tally }
    tally = counted(tally, op)
  }
  return { ok: true, tally }
}
