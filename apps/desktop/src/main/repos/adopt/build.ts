// What adopting a repository would commit: every builder run against the texts at the integration head. The first refusal wins.
import { buildConfig, CONFIG_PATH } from '@/main/repos/adopt/config'
import { buildGitignore, GITIGNORE_PATH } from '@/main/repos/adopt/gitignore'
import { buildSettings, SETTINGS_PATH } from '@/main/repos/adopt/settings'
import { APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH, buildApprovalCheck, buildArtifactsWorkflow } from '@/main/repos/adopt/workflows'
import { MIGRATIONS } from '@/main/repos/config/migrations'
import { codeConfigVersion } from '@/main/repos/config/version'
import type { FileBuild } from '@/types/adoption'
import type { AdoptForm } from '@/utils/adoption'
import { DISPLAY_DEFAULTS, resolveDisplayVocabulary, type DisplayVocabulary } from '@/utils/labels/display'

export const ADOPT_PATHS = [CONFIG_PATH, SETTINGS_PATH, GITIGNORE_PATH, APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH] as const

type BuiltFile = Extract<FileBuild, { ok: true }>

export type AdoptionFiles =
  | { readonly ok: true; readonly vocabulary: DisplayVocabulary; readonly files: readonly BuiltFile[]; readonly summaries: readonly string[] }
  | { readonly ok: false; readonly reason: string }

export interface GitHubLabelSpec {
  readonly name: string
  readonly color: string
  readonly description: string
}

/** A file whose builder says `none` is left out of the tree. */
export function buildAdoptionFiles(params: {
  readonly form: AdoptForm
  readonly texts: Readonly<Record<string, string | null>>
  readonly appVersion: string
  readonly releaseRepo: string
}): AdoptionFiles {
  const { form, texts } = params
  const vocabulary = resolveDisplayVocabulary({ tracker: form.tracker })
  const text = (path: string): string | null => texts[path] ?? null
  const builds: FileBuild[] = [
    buildConfig(form, codeConfigVersion(params.appVersion, MIGRATIONS)),
    buildSettings({ existing: text(SETTINGS_PATH), form }),
    buildGitignore(text(GITIGNORE_PATH)),
    ...(form.modules.approvalGate ? [buildApprovalCheck({ existing: text(APPROVAL_CHECK_PATH), integration: form.integration, vocabulary })] : []),
    buildArtifactsWorkflow({ existing: text(ARTIFACTS_WORKFLOW_PATH), vocabulary, releaseRepo: params.releaseRepo, appVersion: params.appVersion }),
  ]
  const refused = builds.find((build) => !build.ok)
  if (refused !== undefined && !refused.ok) return { ok: false, reason: refused.reason }
  const files = builds.filter((build): build is BuiltFile => build.ok && build.change !== 'none')
  return { ok: true, vocabulary, files, summaries: files.map((file) => file.summary) }
}

/** The missing names as GitHub labels, in vocabulary order; the match is case-insensitive, as GitHub's is. */
export function labelsToCreate(vocabulary: DisplayVocabulary, missing: readonly string[]): GitHubLabelSpec[] {
  const wanted = new Set(missing.map((name) => name.toLowerCase()))
  return vocabulary.labels.flatMap((label) => {
    const def = DISPLAY_DEFAULTS.find((candidate) => candidate.key === label.key)
    return def !== undefined && wanted.has(label.name.toLowerCase()) ? [{ name: label.name, color: def.color, description: def.description }] : []
  })
}
