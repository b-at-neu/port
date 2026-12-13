// port's built-in pre-publish checks, pure: the files at the commit being published go in, a report comes out.
import type { PrePublishFailure, PrePublishReport, ReleaseConfig } from '@/types/release'
import { marketplaceRefs } from '@/utils/release/marketplace'
import { isReadableVersionFile, readVersionIn } from '@/utils/release/version-file'

export const MARKETPLACE_PATH = '.claude-plugin/marketplace.json'

export type FileRead = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string; readonly missing: boolean }

export interface PrePublishInput {
  readonly version: string
  readonly commit: string
  readonly config: Pick<ReleaseConfig, 'versionSource' | 'versionFiles' | 'versionCommand'>
  readonly versionFiles: readonly { readonly path: string; readonly read: FileRead }[]
  readonly marketplace: FileRead
}

function versionFileFailures(input: PrePublishInput): PrePublishFailure[] {
  const { config, version } = input
  if (config.versionSource !== 'package') return []
  const failures: PrePublishFailure[] = []
  for (const { path, read } of input.versionFiles) {
    if (!read.ok) {
      failures.push({ kind: 'unreadable', path, message: read.message })
      continue
    }
    if (config.versionCommand !== null && !isReadableVersionFile(path)) continue
    const found = readVersionIn(path, read.text)
    if (found === null) failures.push({ kind: 'no-version', path })
    else if (found !== version) failures.push({ kind: 'version-mismatch', path, found })
  }
  return failures
}

// An absent marketplace or one with no tag-pinned entry passes, matching the bump.
function marketplaceFailures(input: PrePublishInput): PrePublishFailure[] {
  const { marketplace, version } = input
  if (!marketplace.ok) return marketplace.missing ? [] : [{ kind: 'unreadable', path: MARKETPLACE_PATH, message: marketplace.message }]
  const refs = marketplaceRefs(marketplace.text)
  if (refs === null) return [{ kind: 'marketplace-invalid', path: MARKETPLACE_PATH }]
  return refs.filter((entry) => entry.ref !== `v${version}`).map((entry) => ({ kind: 'marketplace-mismatch', path: MARKETPLACE_PATH, plugin: entry.name, found: entry.ref }))
}

export function evaluatePrePublish(input: PrePublishInput): PrePublishReport {
  const failures = [...versionFileFailures(input), ...marketplaceFailures(input)]
  return failures.length === 0 ? { kind: 'passed' } : { kind: 'failed', commit: input.commit, failures }
}

/** One plain sentence per failure; the page lists them and the publish refusal joins them. */
export function describePrePublishFailure(failure: PrePublishFailure, version: string): string {
  switch (failure.kind) {
    case 'version-mismatch':
      return `${failure.path} carries ${failure.found}, not ${version}.`
    case 'no-version':
      return `${failure.path} has no version port can read.`
    case 'unreadable':
      return `Couldn't read ${failure.path}: ${failure.message}`
    case 'marketplace-mismatch':
      return `${failure.path} pins ${failure.plugin} to ${failure.found}, not v${version}.`
    case 'marketplace-invalid':
      return `${failure.path} isn't valid JSON.`
  }
}
