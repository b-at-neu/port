// `repos.createLabels`: creates the labels a registered repository's config resolves that GitHub lacks. An unreadable label list creates nothing.
import type { AppContext } from '@/main/app/context'
import { labelsToCreate } from '@/main/repos/adopt/build'
import { readAdoptionFacts } from '@/main/github/adoption'
import { appendAudit } from '@/main/github/writes/audit'
import { createGitHubLabels } from '@/main/github/writes/labels-create'
import type { CreateLabelsResult } from '@/types/adoption'
import type { LabelsCreateAuditEntry } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

type CreateLabelsContext = Pick<AppContext, 'repos' | 'git' | 'githubHttp' | 'ghWrite' | 'clock' | 'paths' | 'operatorLogin'>

const refused = (message: string): CreateLabelsResult => ({ ok: false, kind: 'refused', message, created: [] })

export async function createMissingLabels(ctx: CreateLabelsContext, input: { readonly repoId: RepoId }): Promise<CreateLabelsResult> {
  const list = await ctx.repos.list()
  if (!list.ok) return refused(`port couldn't list repositories: ${list.message}`)
  const entry = list.repositories.find((repository) => repository.id === input.repoId)
  if (entry === undefined) return refused(`no repository is registered with id '${input.repoId}'.`)
  if (!('config' in entry)) return refused("port doesn't manage this repository yet.")

  const [owner, name] = entry.config.repo.split('/')
  if (owner === undefined || name === undefined) return refused(`\`${entry.config.repo}\` isn't an owner/name repository.`)

  const vocabulary = entry.config.displayVocabulary
  const facts = await readAdoptionFacts(ctx, { repo: { owner, name }, labelNames: vocabulary.labels.map((label) => label.name) })
  if (facts.labels === null) return { ok: false, kind: 'unreadable', message: facts.problem ?? 'no reply', created: [] }

  const labels = labelsToCreate(vocabulary, facts.labels.missing)
  if (labels.length === 0) return { ok: true, created: [] }

  const outcome = await createGitHubLabels(ctx, { repo: entry.config.repo, labels })
  const message = outcome.failure === null ? null : `Couldn't create the label \`${outcome.failure.name}\` on GitHub: ${outcome.failure.message}.`
  const audit: LabelsCreateAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: entry.config.repo,
    repoId: input.repoId,
    action: 'labels-create',
    created: outcome.created,
    call: outcome.calls.at(-1) ?? null,
    result: message === null ? 'applied' : 'failed',
    failure: message,
  }
  await appendAudit(ctx.paths.userData, audit)
  if (message !== null) return { ok: false, kind: 'failed', message, created: outcome.created }
  return { ok: true, created: outcome.created }
}
