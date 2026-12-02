// What adopting or upgrading a registered repository would need. Reads only: git at origin/HEAD, at most two GitHub calls, and the Linear setup check when a team is named.
import type { AppContext } from '@/main/app/context'
import { readAdoptionFacts, readMergeBranchProtected, type AdoptionFacts } from '@/main/github/adoption'
import { detectBranches, ciScripts, detectPackageManager, parsePackageJson, prefillOf, repoSlugOf } from '@/main/repos/adopt/detect'
import { APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH } from '@/main/repos/adopt/workflows'
import { GITIGNORE_PATH } from '@/main/repos/adopt/gitignore'
import { SETTINGS_PATH } from '@/main/repos/adopt/settings'
import { TRACKER_SCRIPT_PATH } from '@/main/repos/adopt/assets'
import { defaultRefName, listAtDefaultRef, originUrl, readAtDefaultRef, remoteBranches } from '@/main/repos/config/harness'
import { MIGRATIONS, pendingMigrations } from '@/main/repos/config/migrations'
import { appPortVersion } from '@/main/repos/config/version'
import type { AdoptionInspectionReply, AdoptionStatus } from '@/types/adoption'
import { resolveDisplayVocabulary, withTrackerDefaults } from '@/utils/labels/display'
import type { PortVersion, RepoId, RepositoryEntry } from '@/utils/repos'

type InspectContext = Pick<AppContext, 'repos' | 'git' | 'githubHttp' | 'clock' | 'info' | 'linearSetup'>

type Failure = Extract<AdoptionInspectionReply, { ok: false }>

const WORKFLOW_DIR = '.github/workflows/'
const MAX_WORKFLOWS = 20

function statusOf(entry: RepositoryEntry, appVersion: PortVersion): AdoptionStatus | Failure {
  const compatibility = entry.compatibility
  if (compatibility?.state === 'update-port') return { kind: 'ahead', repoVersion: compatibility.repoVersion, appVersion: compatibility.appVersion }
  if ('config' in entry) {
    if (compatibility === undefined) return { ok: false, kind: 'uninspectable', message: "port can't read this repository's config: no version." }
    if (compatibility.state === 'ready') return { kind: 'current', version: compatibility.repoVersion }
    const migrations = pendingMigrations(MIGRATIONS, compatibility.repoVersion, appVersion).map(({ version, kind, summary }) => ({ version, kind, summary }))
    return { kind: 'behind', repoVersion: compatibility.repoVersion, appVersion, required: compatibility.state === 'upgrade-required', migrations }
  }
  if (entry.problem.kind === 'not-port-managed') return { kind: 'unmanaged' }
  return { ok: false, kind: 'uninspectable', message: `port can't read this repository's config: ${entry.problem.kind}.` }
}

type Texts = { readonly ok: true; readonly texts: ReadonlyMap<string, string | null> } | Failure

/** A file that exists but can't be read fails the inspection: reading it as absent would let a builder overwrite the repository's own file. */
async function readTexts(ctx: Pick<InspectContext, 'git'>, root: string, branch: string, paths: readonly string[]): Promise<Texts> {
  const texts = new Map<string, string | null>()
  for (const path of paths) {
    const read = await readAtDefaultRef(ctx, root, path)
    if (read.ok) texts.set(path, read.text)
    else if (read.kind === 'not-found') texts.set(path, null)
    else return unreadable(path, branch, read.message)
  }
  return { ok: true, texts }
}

function unreadable(what: string, branch: string, reason: string): Failure {
  return { ok: false, kind: 'unreadable', message: `Couldn't read \`${what}\` on ${branch}: ${reason}.` }
}

function githubProblemOf(facts: AdoptionFacts, protectedBranch: boolean | null): string | null {
  const reason = facts.problem ?? (protectedBranch === null ? "the branch's rules weren't readable" : null)
  return reason === null ? null : `GitHub couldn't be read (${reason}), so labels and branch protection weren't checked.`
}

export async function inspectAdoption(ctx: InspectContext, input: { readonly repoId: RepoId; readonly linearTeam?: string }): Promise<AdoptionInspectionReply> {
  const list = await ctx.repos.list()
  if (!list.ok) return { ok: false, kind: 'unlistable', message: list.message }
  const entry = list.repositories.find((repository) => repository.id === input.repoId)
  if (entry === undefined) return { ok: false, kind: 'not-registered', message: `no repository is registered with id '${input.repoId}'` }

  const appVersion = entry.compatibility?.appVersion ?? appPortVersion(ctx.info().app)
  const status = statusOf(entry, appVersion)
  if ('ok' in status) return status

  const root = entry.path
  const ref = await defaultRefName(ctx, root)
  if (ref === null) return { ok: false, kind: 'unreadable', message: "Couldn't read the default branch: origin/HEAD is not set." }
  const defaultBranch = ref.replace(/^origin\//, '')

  const branches = await remoteBranches(ctx, root)
  if (!branches.ok) return unreadable('origin branches', defaultBranch, branches.message)
  const rootFiles = await listAtDefaultRef(ctx, root, '')
  if (!rootFiles.ok) return unreadable('the root directory', defaultBranch, rootFiles.message)
  const workflowFiles = await listAtDefaultRef(ctx, root, WORKFLOW_DIR)
  if (!workflowFiles.ok) return unreadable(WORKFLOW_DIR, defaultBranch, workflowFiles.message)

  const workflowPaths = workflowFiles.names
    .filter((name) => /\.ya?ml$/.test(name))
    .slice(0, MAX_WORKFLOWS)
    .map((name) => `${WORKFLOW_DIR}${name}`)
  const existingPaths = [SETTINGS_PATH, GITIGNORE_PATH, APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH, TRACKER_SCRIPT_PATH]
  const packagePaths = rootFiles.names.includes('package.json') ? ['package.json'] : []
  const read = await readTexts(ctx, root, defaultBranch, [...new Set([...packagePaths, ...workflowPaths, ...existingPaths])])
  if (!read.ok) return read
  const { texts } = read
  const textOf = (path: string): string | null => texts.get(path) ?? null

  const packageJson = parsePackageJson(textOf('package.json'))
  const manager = detectPackageManager({ rootFiles: rootFiles.names, packageJson })
  const ci = ciScripts(workflowPaths.map((path) => textOf(path) ?? ''))

  const slug = 'config' in entry ? entry.config.repo : repoSlugOf(await originUrl(ctx, root))
  const vocabulary = 'config' in entry ? entry.config.displayVocabulary : resolveDisplayVocabulary({})
  const [owner, name] = slug?.split('/') ?? []

  let facts: AdoptionFacts = { labels: null, merged: null, problem: null }
  let detected = detectBranches({ defaultBranch, branches: branches.names, merged: null })
  let protectedMergeBranch: boolean | null = null
  let githubProblem: string | null = "`origin` isn't a GitHub repository, so labels and branch protection weren't checked."
  if (owner !== undefined && name !== undefined) {
    const repo = { owner, name }
    facts = await readAdoptionFacts(ctx, { repo, labelNames: vocabulary.labels.map((label) => label.name) })
    detected = detectBranches({ defaultBranch, branches: branches.names, merged: facts.merged })
    protectedMergeBranch = await readMergeBranchProtected(ctx, { repo, branch: detected.integration })
    githubProblem = githubProblemOf(facts, protectedMergeBranch)
  }

  const linear = input.linearTeam === undefined ? null : await ctx.linearSetup.run({ tracker: 'linear', ticketPrefix: input.linearTeam, displayVocabulary: withTrackerDefaults(vocabulary, 'linear') })

  return {
    ok: true,
    inspection: {
      status,
      appVersion,
      defaultBranch,
      prefill: prefillOf({ repo: slug, branches: detected, manager, packageJson, ci, protectedMergeBranch }),
      protectedMergeBranch,
      labels: facts.labels,
      linear,
      existing: {
        settings: textOf(SETTINGS_PATH),
        gitignore: textOf(GITIGNORE_PATH),
        approvalCheck: textOf(APPROVAL_CHECK_PATH),
        artifactsWorkflow: textOf(ARTIFACTS_WORKFLOW_PATH),
        trackerScript: textOf(TRACKER_SCRIPT_PATH),
      },
      githubProblem,
    },
  }
}
