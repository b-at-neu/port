// A release bump moves the plugin marketplace's tag pin with the version files.

const TAG_REF = /^v\d+\.\d+\.\d+$/

/** The manifest with every `git-subdir` entry's tag `ref` moved to `v<version>`; `undefined` when no entry is pinned to a tag, `null` when the text is not JSON. */
export function withMarketplaceRef(text: string, version: string): string | null | undefined {
  let manifest: unknown
  try {
    manifest = JSON.parse(text)
  } catch {
    return null
  }
  const plugins = typeof manifest === 'object' && manifest !== null ? (manifest as { plugins?: unknown }).plugins : undefined
  if (!Array.isArray(plugins)) return undefined
  let changed = false
  for (const plugin of plugins as unknown[]) {
    const source = typeof plugin === 'object' && plugin !== null ? (plugin as { source?: unknown }).source : undefined
    if (typeof source !== 'object' || source === null) continue
    const pinned = source as { source?: unknown; ref?: unknown }
    if (pinned.source !== 'git-subdir' || typeof pinned.ref !== 'string' || !TAG_REF.test(pinned.ref)) continue
    pinned.ref = `v${version}`
    changed = true
  }
  return changed ? `${JSON.stringify(manifest, null, 2)}\n` : undefined
}
