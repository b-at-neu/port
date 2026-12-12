// Pure phase resolution — the order mirrors the release skill's "Resolve the version" and "State detection".
import type { PhaseInput, PullLink, ReleasePhase, ReleasePrInput } from '@/types/release'
import { releaseTag, versionOfBumpBranch, versionOfReleaseTitle } from '@/utils/release/format'
import { normalizeVersion, stableVersion } from '@/utils/release/version'

function linkOf(pr: ReleasePrInput): PullLink {
  return { number: pr.number, url: pr.url }
}

function guardOf(input: PhaseInput): ReleasePhase | null {
  if (!input.moduleEnabled) return { kind: 'off' }
  if (input.production === null) return { kind: 'single-branch' }
  if (input.versionSource === 'package' && input.versionFiles.length === 0) return { kind: 'misconfigured' }
  return null
}

function titleVersion(pr: ReleasePrInput): string | null {
  const raw = versionOfReleaseTitle(pr.title)
  return raw === null ? null : normalizeVersion(raw)
}

// Only the tag of the version being published counts: an old tag with no release is not a half-finished one.
function taggedOid(input: PhaseInput, version: string): string | null {
  return input.tags.get(releaseTag(version)) ?? null
}

/** The first matching case wins, so a half-finished release resumes from wherever it stopped. */
export function resolvePhase(input: PhaseInput): ReleasePhase {
  const guard = guardOf(input)
  if (guard !== null) return guard

  const pending = input.bumpBranches.filter((branch) => !branch.merged)
  if (pending.length > 1) return { kind: 'conflict', branches: pending.map((branch) => branch.name) }
  const bump = pending[0]
  if (bump !== undefined) {
    const version = normalizeVersion(versionOfBumpBranch(bump.name) ?? '')
    if (version !== null) return { kind: 'waiting-bump', version, bumpPr: bump.pr, releasePr: input.openReleasePr === null ? null : linkOf(input.openReleasePr) }
  }

  if (input.openReleasePr !== null) {
    return { kind: 'waiting-merge', version: titleVersion(input.openReleasePr) ?? stableVersion(input.integrationVersion), releasePr: linkOf(input.openReleasePr) }
  }

  const closed = input.lastClosedReleasePr
  const closedVersion = closed === null ? null : titleVersion(closed)
  if (closed !== null && closed.merged && closedVersion !== null && !input.publishedTags.has(releaseTag(closedVersion))) {
    return { kind: 'ready-to-publish', version: closedVersion, tagged: taggedOid(input, closedVersion) }
  }
  const productionVersion = input.versionSource === 'package' ? stableVersion(input.productionVersion) : null
  if (productionVersion !== null && !input.publishedTags.has(releaseTag(productionVersion))) {
    return { kind: 'ready-to-publish', version: productionVersion, tagged: taggedOid(input, productionVersion) }
  }

  if (closed !== null && !closed.merged && closedVersion !== null && !input.publishedTags.has(releaseTag(closedVersion))) {
    return { kind: 'abandoned', version: closedVersion, releasePr: linkOf(closed) }
  }

  if (input.versionSource === 'package') {
    const integration = stableVersion(input.integrationVersion)
    if (integration !== null && integration !== stableVersion(input.productionVersion)) return { kind: 'bumped', version: integration }
  }

  return { kind: input.gatherEmpty ? 'nothing-to-release' : 'idle' }
}
