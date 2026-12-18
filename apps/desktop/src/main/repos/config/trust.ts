// Whether Claude Code has accepted its trust dialog for a repository — the one read of its global config.
import { pathOps } from '@/main/platform/paths'
import type { Platform } from '@/main/platform'
import type { PathOps } from '@/types/platform'

export type FolderTrust = 'trusted' | 'untrusted' | 'unknown'

function isTrustedKey(key: string, entry: unknown, root: string, ops: Pick<PathOps, 'samePath' | 'contains'>): boolean {
  if (typeof entry !== 'object' || entry === null || (entry as { readonly hasTrustDialogAccepted?: unknown }).hasTrustDialogAccepted !== true) return false
  try {
    return ops.samePath(key, root) || ops.contains(key, root)
  } catch {
    // A relative or empty key throws; a stray key must not crash inspection.
    return false
  }
}

/** Trusted when the root or any ancestor has an accepted entry; a descendant's trust never covers the root. */
export function trustFromGlobalConfig(value: unknown, root: string, ops: Pick<PathOps, 'samePath' | 'contains'>): FolderTrust {
  if (typeof value !== 'object' || value === null) return 'unknown'
  const projects = (value as { readonly projects?: unknown }).projects
  if (typeof projects !== 'object' || projects === null || Array.isArray(projects)) return 'unknown'
  const trusted = Object.entries(projects).some(([key, entry]) => isTrustedKey(key, entry, root, ops))
  return trusted ? 'trusted' : 'untrusted'
}

/** Any read or shape failure is `unknown`, so a missing config never shows a warning. */
export async function folderTrustOf(ctx: Pick<Platform, 'fs' | 'claudeConfigFile'>, root: string): Promise<FolderTrust> {
  const result = await ctx.fs.readJson(ctx.claudeConfigFile)
  if (!result.ok) return 'unknown'
  return trustFromGlobalConfig(result.value, root, pathOps)
}
