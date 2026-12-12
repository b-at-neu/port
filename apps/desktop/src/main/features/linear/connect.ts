// `linear.connect`: proposes `tracker` and `ticketPrefix` as a config pull request. Never merges; the dispatch gate, not this, refuses a broken team.
import type { AppContext } from '@/main/app/context'
import { readAllowBase } from '@/main/github/allow'
import { proposeLinearConnect } from '@/main/github/writes/linear-connect'
import { linearConnectBranch, mergeTrackerConfig } from '@/main/features/linear/tracker-config'
import { runConfigChecks } from '@/main/repos/checks/pass'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { readyEntryOf } from '@/main/pipeline/context'
import type { LinearConnectResult } from '@/types/linear'
import type { RepoId } from '@/utils/repos'

type ConnectContext = Pick<AppContext, 'repos' | 'paths' | 'githubHttp' | 'ghWrite' | 'git' | 'clock' | 'fs' | 'shell'>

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

  const checked = await runConfigChecks(ctx, {
    root: entry.path,
    integration,
    headOid: base.head.oid,
    configText: merged.files.find((file) => file.path === CONFIG_PATH)?.content ?? '',
    files: merged.files,
  })
  const proposed = await proposeLinearConnect(
    ctx,
    { repo: entry.config.repo, repoId, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files: checked.files, teamKey, branch, integration, checks: checked.report },
  )
  if (!proposed.ok) return { kind: 'failed', step: proposed.step, message: proposed.message }
  return { kind: 'proposed', number: proposed.number, url: proposed.url }
}
