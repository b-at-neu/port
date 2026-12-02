import { TRACKER_SCRIPT_PATH, approvalCheck, artifactsWorkflow, releaseRefOf, trackerScript } from '@/main/repos/adopt/assets'
import { changeOf, fill, unsafeLabel, unsafeLabelReason } from '@/main/repos/adopt/file'
import type { FileBuild, FileChange } from '@/types/adoption'
import type { DisplayKey, DisplayVocabulary } from '@/utils/labels/display'

export const APPROVAL_CHECK_PATH = '.github/workflows/approval-check.yml'
export const ARTIFACTS_WORKFLOW_PATH = '.github/workflows/artifacts.yml'

const nameOf = (vocabulary: DisplayVocabulary, key: DisplayKey): string => vocabulary.labels.find((label) => label.key === key)?.name ?? key

/** The sentence opener for a file that is new, changed, or already as built. */
function summarise(change: FileChange, add: string, update: string, current: string): string {
  if (change === 'create') return add
  return change === 'edit' ? update : current
}

function built(path: string, existing: string | null, content: string, add: string, update: string, current: string): FileBuild {
  const change = changeOf(existing, content)
  return { ok: true, path, content, change, summary: summarise(change, add, update, current) }
}

export function buildApprovalCheck({ existing, integration, vocabulary }: { readonly existing: string | null; readonly integration: string; readonly vocabulary: DisplayVocabulary }): FileBuild {
  const markerLabel = nameOf(vocabulary, 'port')
  const approvedLabel = nameOf(vocabulary, 'approved')
  const blocking = vocabulary.labels.filter((label) => label.role === 'in-flight' || label.role === 'gate').map((label) => label.name)
  const unsafe = unsafeLabel([markerLabel, approvedLabel, ...blocking])
  if (unsafe !== undefined) return { ok: false, path: APPROVAL_CHECK_PATH, reason: unsafeLabelReason(unsafe) }

  const indent = /^( *).*\{\{blockingLabels\}\}/m.exec(approvalCheck)?.[1] ?? ''
  const content = fill(approvalCheck, { integration, markerLabel, approvedLabel, blockingLabels: blocking.join(`\n${indent}`) })
  return built(
    APPROVAL_CHECK_PATH,
    existing,
    content,
    `Add the approval check workflow, gating pull requests into \`${integration}\``,
    `Update the approval check workflow, gating pull requests into \`${integration}\``,
    'The approval check workflow is already current',
  )
}

export function buildArtifactsWorkflow({
  existing,
  vocabulary,
  releaseRepo,
  appVersion,
}: {
  readonly existing: string | null
  readonly vocabulary: DisplayVocabulary
  readonly releaseRepo: string
  readonly appVersion: string
}): FileBuild {
  const markerLabel = nameOf(vocabulary, 'port')
  const approvedLabel = nameOf(vocabulary, 'approved')
  const unsafe = unsafeLabel([markerLabel, approvedLabel])
  if (unsafe !== undefined) return { ok: false, path: ARTIFACTS_WORKFLOW_PATH, reason: unsafeLabelReason(unsafe) }

  const releaseRef = releaseRefOf(appVersion) ?? 'main'
  const content = fill(artifactsWorkflow, { markerLabel, approvedLabel, releaseRepo, releaseRef })
  const checker = releaseRef === 'main' ? "port `main`'s checker in CI (this build isn't a release)" : `port \`${releaseRef}\`'s checker in CI`
  return built(
    ARTIFACTS_WORKFLOW_PATH,
    existing,
    content,
    `Add the artifacts workflow, running ${checker}`,
    `Update the artifacts workflow, running ${checker}`,
    'The artifacts workflow is already current',
  )
}

export function buildTrackerScript(existing: string | null): FileBuild {
  return built(
    TRACKER_SCRIPT_PATH,
    existing,
    trackerScript,
    `Add \`${TRACKER_SCRIPT_PATH}\`, the ticket CLI \`/port:scope\` uses`,
    `Update \`${TRACKER_SCRIPT_PATH}\`, the ticket CLI \`/port:scope\` uses`,
    `\`${TRACKER_SCRIPT_PATH}\` is already current`,
  )
}
