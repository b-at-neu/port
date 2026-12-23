// `linear.connect`: proposes `tracker` and `ticketPrefix` as a config pull request. Never merges; the dispatch gate, not this, refuses a broken team.
import type { AppContext } from '@/main/app/context'
import { readAllowBase } from '@/main/github/allow'
import { appendAudit } from '@/main/github/writes/audit'
import { proposeLinearConnect } from '@/main/github/writes/linear-connect'
import { configTicket } from '@/main/features/repos/config-ticket'
import { linearConnectBranch, mergeTrackerConfig } from '@/main/features/linear/tracker-config'
import { runConfigChecks } from '@/main/repos/checks/pass'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { readyEntryOf } from '@/main/pipeline/context'
import type { LinearConnectResult } from '@/types/linear'
import { isLinearConnectAuditEntry, type LinearConnectAuditEntry } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

type ConnectContext = Pick<AppContext, 'repos' | 'paths' | 'githubHttp' | 'ghWrite' | 'git' | 'clock' | 'fs' | 'shell' | 'tracker' | 'operatorLogin'>

export async function connectLinear(ctx: ConnectContext, input: { readonly repoId: RepoId; readonly teamKey: string }): Promise<LinearConnectResult> {
  const { repoId, teamKey } = input
  const entry = await readyEntryOf(ctx, "'linear:connect'", repoId, (message) => `'linear:connect' could not list repositories: ${message}`)
  const integration = entry.config.branches.integration
  const branch = linearConnectBranch(teamKey)
  const base = await readAllowBase(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, integration, branch })
  if (!base.ok) return { kind: 'failed', step: 'read', message: base.message }
  if (base.openPr !== null) return { kind: 'already-proposed', ...base.openPr }

  const merged = mergeTrackerConfig({ configText: base.configText, teamKey })
  if (merged.kind === 'already-set') return { kind: 'already-connected', integration }
  if (merged.kind === 'unparseable') return { kind: 'failed', step: 'read', message: `.claude/port.config.json isn't valid JSON on ${integration}` }
  if (merged.kind === 'invalid') return { kind: 'failed', step: 'read', message: merged.message }

  const audit = (fields: Pick<LinearConnectAuditEntry, 'ticket' | 'call' | 'result' | 'failure'>): Promise<unknown> => {
    const record: LinearConnectAuditEntry = { at: ctx.clock.now().toISOString(), repo: entry.config.repo, repoId, action: 'linear-connect', team: teamKey, ...fields }
    return appendAudit(ctx.paths.userData, record)
  }

  const ticket = await configTicket(ctx, {
    target: { repo: { owner: entry.config.owner, name: entry.config.name }, repoId, repoRoot: entry.path, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    prefix: entry.config.ticketPrefix,
    title: `Connect Linear team ${teamKey}`,
    body: `Sets \`tracker\` to \`linear\` and \`ticketPrefix\` to \`${teamKey}\` in \`.claude/port.config.json\`. Opened from port's Tickets tab.\n`,
    previous: isLinearConnectAuditEntry,
    match: (earlier) => earlier.team === teamKey && earlier.repoId === repoId,
  })
  if (!ticket.ok) {
    await audit({ ticket: null, call: null, result: 'failed', failure: ticket.message })
    return { kind: 'failed', step: 'ticket', message: ticket.message }
  }

  const checked = await runConfigChecks(ctx, {
    root: entry.path,
    integration,
    headOid: base.head.oid,
    configText: merged.files.find((file) => file.path === CONFIG_PATH)?.content ?? '',
    files: merged.files,
  })
  const calls: string[][] = []
  const proposed = await proposeLinearConnect(
    ctx,
    { repo: entry.config.repo, repoId, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files: checked.files, teamKey, branch, integration, checks: checked.report, ticket: ticket.key },
    calls,
  )
  await audit({ ticket: ticket.number, call: calls.at(-1) ?? null, result: proposed.ok ? 'applied' : 'failed', failure: proposed.ok ? null : proposed.message })
  if (!proposed.ok) return { kind: 'failed', step: proposed.step, message: proposed.message }
  return { kind: 'proposed', number: proposed.number, url: proposed.url }
}
