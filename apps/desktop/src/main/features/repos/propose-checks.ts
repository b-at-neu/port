// `repos.proposeChecks`: proposes a new `commands.checks` list as a config pull request. Never merges; a stale edit or an unreadable config fails closed with no write.
import type { AppContext } from '@/main/app/context'
import { readAllowBase } from '@/main/github/allow'
import { proposeChecks as writeChecks } from '@/main/github/writes/checks-propose'
import { CHECKS_BRANCH, mergeChecksConfig } from '@/main/features/repos/checks-config'
import { readyEntryOf } from '@/main/pipeline/context'
import type { ProposeChecksResult } from '@/types/checks-proposal'
import type { CheckEntry, RepoId } from '@/utils/repos'

type ProposeContext = Pick<AppContext, 'repos' | 'paths' | 'githubHttp' | 'ghWrite' | 'git' | 'clock' | 'operatorLogin'>

export async function proposeChecks(ctx: ProposeContext, input: { readonly repoId: RepoId; readonly from: readonly CheckEntry[]; readonly to: readonly CheckEntry[] }): Promise<ProposeChecksResult> {
  const { repoId, from, to } = input
  const entry = await readyEntryOf(ctx, "'repos:proposeChecks'", repoId, (message) => `'repos:proposeChecks' could not list repositories: ${message}`)
  const integration = entry.config.branches.integration
  const base = await readAllowBase(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, integration, branch: CHECKS_BRANCH })
  if (!base.ok) return { ok: false, kind: 'failed', step: 'read', message: base.message }
  if (base.openPr !== null) return { ok: true, kind: 'already-proposed', ...base.openPr }

  const merged = mergeChecksConfig({ configText: base.configText, from, to })
  if (merged.kind === 'already-set') return { ok: true, kind: 'already-set', integration }
  if (merged.kind === 'stale' || merged.kind === 'unparseable') return { ok: false, kind: merged.kind, integration }
  if (merged.kind === 'invalid') return { ok: false, kind: 'invalid', message: merged.message }

  const calls: string[][] = []
  const proposed = await writeChecks(
    ctx,
    { repo: entry.config.repo, repoId, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files: merged.files, branch: CHECKS_BRANCH, integration, checks: to },
    calls,
  )
  if (!proposed.ok) return { ok: false, kind: 'failed', step: proposed.step, message: proposed.message }
  return { ok: true, kind: 'proposed', number: proposed.number, url: proposed.url }
}
