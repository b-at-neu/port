// `repos.adopt`: tracker setup first, then one pull request holding every file adoption needs. Nothing is written until the check, read and build phases have passed; tracker items already created are never rolled back.
import type { AppContext } from '@/main/app/context'
import { configTicket } from '@/main/features/repos/config-ticket'
import { ADOPT_PATHS, buildAdoptionFiles, labelsToCreate, type AdoptionFiles } from '@/main/repos/adopt/build'
import { runConfigChecks } from '@/main/repos/checks/pass'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { repoSlugOf } from '@/main/repos/adopt/detect'
import { originUrl } from '@/main/repos/config/harness'
import { readAdoptionFacts } from '@/main/github/adoption'
import { readAdoptBase, type AdoptBaseRead } from '@/main/github/adopt-base'
import { appendAudit } from '@/main/github/writes/audit'
import { proposeAdoption } from '@/main/github/writes/adopt'
import { createGitHubLabels } from '@/main/github/writes/labels-create'
import { creatablesOf, createMissing } from '@/main/linear/setup-create'
import type { AdoptCreated, AdoptResult } from '@/types/adoption'
import type { LinearSetupResult, LinearSetupSubject } from '@/types/linear'
import { isAdoptAuditEntry, type AdoptAuditEntry } from '@/types/writes'
import { ADOPT_BRANCH, isSafeRef, type AdoptForm } from '@/utils/adoption'
import type { RepoId } from '@/utils/repos'

type AdoptContext = Pick<AppContext, 'repos' | 'git' | 'fs' | 'shell' | 'githubHttp' | 'ghWrite' | 'clock' | 'info' | 'paths' | 'linearSetup' | 'secrets' | 'env' | 'linearHttp' | 'telemetry' | 'tracker' | 'operatorLogin'>

type Built = Extract<AdoptionFiles, { ok: true }>

type Base = Extract<AdoptBaseRead, { ok: true }>

interface Attempt {
  readonly githubLabels: string[]
  readonly linear: string[]
  readonly calls: string[][]
  ticket: number | null
  number: number | null
}

const refused = (reason: string): AdoptResult => ({ kind: 'refused', reason })

const createdOf = (attempt: Attempt): AdoptCreated => ({ githubLabels: [...attempt.githubLabels], linear: [...attempt.linear] })

const failed = (attempt: Attempt, step: Extract<AdoptResult, { kind: 'failed' }>['step'], message: string): AdoptResult => ({ kind: 'failed', step, message, created: createdOf(attempt) })

/** A config pointing at a team port can't reach would only be held by the dispatch gate, so it stops before the pull request. */
function linearStop(result: LinearSetupResult): string | null {
  if (result.kind === 'unavailable') return `Couldn't check team \`${result.team}\` in Linear: ${result.message}.`
  if (result.kind !== 'failed') return null
  return result.problems.find((problem) => problem.kind === 'key' || problem.kind === 'team-not-found')?.message ?? null
}

type LinearStep = { readonly ok: true; readonly result: LinearSetupResult } | { readonly ok: false; readonly failure: AdoptResult }

async function setUpLinear(ctx: AdoptContext, subject: LinearSetupSubject, attempt: Attempt): Promise<LinearStep> {
  const before = await ctx.linearSetup.run(subject)
  const stop = linearStop(before)
  if (stop !== null) return { ok: false, failure: failed(attempt, 'linear', stop) }
  const creatables = creatablesOf(subject, before)
  if (creatables.length === 0) return { ok: true, result: before }
  const outcome = await createMissing(ctx, subject, creatables)
  attempt.linear.push(...outcome.created)
  if (outcome.failure !== null) return { ok: false, failure: failed(attempt, 'linear', outcome.failure.message) }
  return { ok: true, result: await ctx.linearSetup.run(subject) }
}

async function createLabels(ctx: AdoptContext, params: { readonly repo: { readonly owner: string; readonly name: string }; readonly built: Built; readonly attempt: Attempt }): Promise<AdoptResult | null> {
  const { repo, built, attempt } = params
  const facts = await readAdoptionFacts(ctx, { repo, labelNames: built.vocabulary.labels.map((label) => label.name) })
  if (facts.labels === null) return failed(attempt, 'labels', `Couldn't check which labels exist on GitHub (${facts.problem ?? 'no reply'}), so none were created.`)
  const outcome = await createGitHubLabels(ctx, { repo: `${repo.owner}/${repo.name}`, labels: labelsToCreate(built.vocabulary, facts.labels.missing) })
  attempt.githubLabels.push(...outcome.created)
  attempt.calls.push(...outcome.calls)
  if (outcome.failure === null) return null
  const lead = outcome.created.length === 0 ? '' : `Created ${outcome.created.join(', ')}. `
  return failed(attempt, 'labels', `${lead}Couldn't create the label \`${outcome.failure.name}\` on GitHub: ${outcome.failure.message}.`)
}

/** The write phase: GitHub labels, then Linear, then the pull request unless one is already open. */
async function write(ctx: AdoptContext, params: { readonly repoId: RepoId; readonly root: string; readonly form: AdoptForm; readonly base: Base; readonly built: Built; readonly attempt: Attempt }): Promise<AdoptResult> {
  const { repoId, root, form, base, built, attempt } = params
  const [owner = '', name = ''] = form.repo.split('/')

  const labels = await createLabels(ctx, { repo: { owner, name }, built, attempt })
  if (labels !== null) return labels

  let linear: LinearSetupResult | null = null
  if (form.tracker === 'linear' && form.ticketPrefix !== null) {
    const setup = await setUpLinear(ctx, { tracker: 'linear', ticketPrefix: form.ticketPrefix, displayVocabulary: built.vocabulary }, attempt)
    if (!setup.ok) return setup.failure
    linear = setup.result
  }

  if (base.openPr !== null) {
    attempt.number = base.openPr.number
    return { kind: 'already-proposed', ...base.openPr, created: createdOf(attempt), linear }
  }
  const prefix = form.tracker === 'linear' && form.ticketPrefix !== null ? form.ticketPrefix : '#'
  const override: LinearSetupSubject | undefined = linear === null ? undefined : { tracker: 'linear', ticketPrefix: prefix, displayVocabulary: built.vocabulary }
  const ticket = await configTicket(ctx, {
    target: { repo: { owner, name }, repoId, repoRoot: root, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    prefix,
    title: 'Adopt port',
    body: `${built.summaries.map((summary) => `- ${summary}`).join('\n')}\n`,
    ...(override === undefined ? {} : { linear: override }),
    previous: isAdoptAuditEntry,
    match: (earlier) => earlier.repoId === repoId && earlier.repo === form.repo,
  })
  if (!ticket.ok) return failed(attempt, 'ticket', ticket.message)
  attempt.ticket = ticket.number
  const checked = await runConfigChecks(ctx, {
    root,
    integration: form.integration,
    headOid: base.head.oid,
    configText: built.files.find((file) => file.path === CONFIG_PATH)?.content ?? '',
    files: built.files.map((file) => ({ path: file.path, content: file.content })),
  })
  const proposed = await proposeAdoption(
    ctx,
    { repo: form.repo, repoId, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files: checked.files, summaries: built.summaries, created: createdOf(attempt), integration: form.integration, checks: checked.report, ticket: ticket.key },
    attempt.calls,
  )
  if (!proposed.ok) return failed(attempt, proposed.step, proposed.message)
  attempt.number = proposed.number
  return { kind: 'proposed', number: proposed.number, url: proposed.url, created: createdOf(attempt), linear }
}

export async function adoptRepository(ctx: AdoptContext, input: { readonly repoId: RepoId; readonly form: AdoptForm }): Promise<AdoptResult> {
  const { repoId, form } = input
  const list = await ctx.repos.list()
  if (!list.ok) return refused(`port couldn't list repositories: ${list.message}`)
  const entry = list.repositories.find((repository) => repository.id === repoId)
  if (entry === undefined) return refused(`no repository is registered with id '${repoId}'.`)
  if ('config' in entry) return refused('port already manages this repository. Use the upgrade on its Overview tab instead.')
  if (entry.problem.kind !== 'not-port-managed') return refused(`port can't adopt this repository: ${entry.problem.kind}.`)

  const slug = repoSlugOf(await originUrl(ctx, entry.path))
  if (slug === null) return refused("This checkout's `origin` isn't a GitHub repository, so port can't adopt it.")
  if (slug.toLowerCase() !== form.repo.toLowerCase()) return refused(`The form names \`${form.repo}\`, but this checkout's \`origin\` is \`${slug}\`.`)
  if (!isSafeRef(form.integration)) return refused(`\`${form.integration}\` isn't a branch name port will use.`)
  if (form.tracker === 'linear' && form.ticketPrefix === null) return refused('A Linear repository needs a team key.')

  const [owner = '', name = ''] = form.repo.split('/')
  const base = await readAdoptBase(ctx, { repo: { owner, name }, integration: form.integration, paths: ADOPT_PATHS, branch: ADOPT_BRANCH })
  if (!base.ok) return { kind: 'failed', step: 'read', message: `Couldn't read \`${form.integration}\`: ${base.message}.`, created: { githubLabels: [], linear: [] } }
  if (base.texts[CONFIG_PATH] !== null) return refused(`\`${CONFIG_PATH}\` is already on \`${form.integration}\`, so this repository is adopted. Fetch, and port will pick it up.`)

  const built = buildAdoptionFiles({ form, texts: base.texts, appVersion: ctx.info().app, releaseRepo: __PORT_RELEASE_REPO__ })
  if (!built.ok) return refused(built.reason)

  const attempt: Attempt = { githubLabels: [], linear: [], calls: [], ticket: null, number: null }
  const result = await write(ctx, { repoId, root: entry.path, form, base, built, attempt })
  const audit: AdoptAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: form.repo,
    repoId,
    action: 'repo-adopt',
    githubLabels: attempt.githubLabels,
    linear: attempt.linear,
    ticket: attempt.ticket,
    number: attempt.number,
    call: attempt.calls.at(-1) ?? null,
    result: result.kind === 'failed' ? 'failed' : 'applied',
    failure: result.kind === 'failed' ? result.message : null,
  }
  await appendAudit(ctx.paths.userData, audit)
  if (result.kind === 'proposed') ctx.telemetry.track('repository_adopted', { tracker: form.tracker })
  return result
}
