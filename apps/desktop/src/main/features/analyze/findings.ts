// Files the findings the operator picked on the wrap-up card as tickets, in order, stopping at the first one that does not land. Every outcome is a tool-result text for the agent to relay; nothing throws.
import type { AppContext } from '@/main/app/context'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import { currentBranch } from '@/main/features/analyze/write'
import type { FlowRun } from '@/main/features/flow/definitions'
import { readAdoptBase } from '@/main/github/adopt-base'
import type { WrapUpInput } from '@/types/analyze'
import type { TicketWriteResult } from '@/types/ticket-writes'
import { findingBody } from '@/utils/analyze/pr'

export type FindingsContext = Pick<AppContext, 'tracker' | 'git' | 'githubHttp' | 'clock' | 'paths'>

function whyNot(result: Exclude<TicketWriteResult, { ok: true }>): string {
  if (result.kind === 'may-exist') return `${result.message} It may already exist; check the tracker before filing it again.`
  if (result.kind === 'invalid' || result.kind === 'failed' || result.kind === 'ownership-unreadable') return result.message
  if (result.kind === 'owned-by-terminal') return TERMINAL_OWNS_COPY
  return `the tracker refused it (${result.kind})`
}

export async function fileFindings(ctx: FindingsContext, run: FlowRun, input: WrapUpInput, picked: readonly string[]): Promise<string> {
  const { entry, cwd } = run
  const chosen = input.findings.filter((item) => picked.includes(item.id))
  if (chosen.length === 0) return 'Nothing was picked; no tickets were filed.'

  const branch = await currentBranch(ctx, cwd)
  if (branch === null) return "Couldn't read this session's branch; no tickets were filed."
  const base = await readAdoptBase(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, integration: entry.config.branches.integration, paths: [], branch })
  if (!base.ok) return `Couldn't read the analyze pull request: ${base.message}. No tickets were filed.`

  const target = { repo: { owner: entry.config.owner, name: entry.config.name }, repoId: entry.id, repoRoot: entry.path, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp }
  const lines: string[] = []
  for (const [index, item] of chosen.entries()) {
    const created = await ctx.tracker.createTicket({ target, title: item.title, body: findingBody(item, base.openPr) })
    if (!created.ok) {
      const left = chosen.slice(index + 1).length
      lines.push(`Stopped at "${item.title}": ${whyNot(created)}${left > 0 ? ` ${String(left)} more were not filed.` : ''}`)
      break
    }
    lines.push(`Filed ${created.url ?? `#${String(created.number)}`}: ${item.title}`)
  }
  return lines.join('\n')
}
