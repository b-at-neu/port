// A release bump moves the plugin marketplace's tag pin with the version files, and the pre-publish check reads the pins back.

const TAG_REF = /^v\d+\.\d+\.\d+$/

interface PinnedEntry {
  readonly name: string
  readonly pinned: { ref: string }
}

/** The manifest's `git-subdir` entries whose `ref` satisfies `isPinned`; `null` when the text is not JSON, and the parsed manifest for callers that rewrite it. */
function walkPinned(text: string, isPinned: (ref: string) => boolean): { readonly manifest: unknown; readonly entries: readonly PinnedEntry[] } | null {
  let manifest: unknown
  try {
    manifest = JSON.parse(text)
  } catch {
    return null
  }
  const plugins = typeof manifest === 'object' && manifest !== null ? (manifest as { plugins?: unknown }).plugins : undefined
  const entries: PinnedEntry[] = []
  if (!Array.isArray(plugins)) return { manifest, entries }
  for (const plugin of plugins as unknown[]) {
    if (typeof plugin !== 'object' || plugin === null) continue
    const source = (plugin as { source?: unknown }).source
    if (typeof source !== 'object' || source === null) continue
    const pinned = source as { source?: unknown; ref?: unknown }
    if (pinned.source !== 'git-subdir' || typeof pinned.ref !== 'string' || !isPinned(pinned.ref)) continue
    const name = (plugin as { name?: unknown }).name
    entries.push({ name: typeof name === 'string' ? name : '', pinned: pinned as { ref: string } })
  }
  return { manifest, entries }
}

/** The manifest with every `git-subdir` entry's tag `ref` moved to `v<version>`; `undefined` when no entry is pinned to a tag, `null` when the text is not JSON. */
export function withMarketplaceRef(text: string, version: string): string | null | undefined {
  const walked = walkPinned(text, (ref) => TAG_REF.test(ref))
  if (walked === null) return null
  if (walked.entries.length === 0) return undefined
  for (const entry of walked.entries) entry.pinned.ref = `v${version}`
  return `${JSON.stringify(walked.manifest, null, 2)}\n`
}

/** The tag-pinned `git-subdir` entries (a prerelease pin counts), or `null` when the text is not JSON. */
export function marketplaceRefs(text: string): readonly { readonly name: string; readonly ref: string }[] | null {
  const walked = walkPinned(text, (ref) => TAG_REF.test(ref) || /^v\d/.test(ref))
  return walked === null ? null : walked.entries.map((entry) => ({ name: entry.name, ref: entry.pinned.ref }))
}
