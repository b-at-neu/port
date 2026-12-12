// What a registered repository looks like to the harness that would actually dispatch agents in it: the default branch at origin/HEAD, never the checked-out files. Every step degrades to a diagnostic rather than a failure.
import type { Platform } from '@/main/platform'
import type { CommandResult } from '@/types/platform'
import type { RefRead } from '@/main/repos/config/effective'
import { CONFIG_PATH } from '@/main/repos/config/paths'

const DEFAULT_REF = 'refs/remotes/origin/HEAD'

function reasonOf(result: Exclude<CommandResult, { readonly ok: true }>): string {
  return 'stderr' in result && result.stderr.trim() !== '' ? result.stderr.trim() : result.kind
}

type DefaultRef = { readonly ok: true } | { readonly ok: false; readonly message: string }

/** A missing `origin/HEAD` is restored once with `set-head --auto`; still missing means stage agents could not read their config either. */
async function resolveDefaultRef(ctx: Pick<Platform, 'git'>, root: string): Promise<DefaultRef> {
  const first = await ctx.git(['rev-parse', '--verify', '--quiet', DEFAULT_REF], root)
  if (first.ok) return { ok: true }

  const restored = await ctx.git(['remote', 'set-head', 'origin', '--auto'], root)
  if (!restored.ok) return { ok: false, message: reasonOf(restored) }

  const second = await ctx.git(['rev-parse', '--verify', '--quiet', DEFAULT_REF], root)
  return second.ok ? { ok: true } : { ok: false, message: 'origin/HEAD is not set' }
}

/** `git show origin/HEAD:<path>`; git's exit 128 for "does not exist" is `not-found`, any other failure `unreadable`. Git pathspecs use a literal `/`. */
export async function readAtDefaultRef(ctx: Pick<Platform, 'git'>, root: string, relPath: string): Promise<RefRead> {
  const ref = await resolveDefaultRef(ctx, root)
  if (!ref.ok) return { ok: false, kind: 'ref-unreadable', message: ref.message }

  const shown = await ctx.git(['show', `${DEFAULT_REF}:${relPath}`], root)
  if (shown.ok) return { ok: true, text: shown.stdout }
  if (shown.kind === 'nonzero' && shown.code === 128 && /does not exist|exists on disk, but not in/i.test(shown.stderr)) {
    return { ok: false, kind: 'not-found', message: `${relPath} is not on the default branch` }
  }
  return { ok: false, kind: 'unreadable', message: reasonOf(shown) }
}

export type RefListing = { readonly ok: true; readonly names: readonly string[] } | { readonly ok: false; readonly message: string }

/** Entry names of a directory at `origin/HEAD` (`''` for the root); `dir` carries its trailing `/` and git pathspecs use a literal `/`. */
export async function listAtDefaultRef(ctx: Pick<Platform, 'git'>, root: string, dir: string): Promise<RefListing> {
  const ref = await resolveDefaultRef(ctx, root)
  if (!ref.ok) return { ok: false, message: ref.message }
  const listed = await ctx.git(dir === '' ? ['ls-tree', '--name-only', DEFAULT_REF] : ['ls-tree', '--name-only', DEFAULT_REF, '--', dir], root)
  if (!listed.ok) return { ok: false, message: reasonOf(listed) }
  const prefix = dir === '' ? '' : dir.endsWith('/') ? dir : `${dir}/`
  const names = listed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => (prefix !== '' && line.startsWith(prefix) ? line.slice(prefix.length) : line))
  return { ok: true, names }
}

/** Branch names under `origin/`, without the prefix and without `HEAD`. */
export async function remoteBranches(ctx: Pick<Platform, 'git'>, root: string): Promise<RefListing> {
  const listed = await ctx.git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/'], root)
  if (!listed.ok) return { ok: false, message: reasonOf(listed) }
  const names = listed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('origin/'))
    .map((line) => line.slice('origin/'.length))
    .filter((name) => name !== '' && name !== 'HEAD')
  return { ok: true, names }
}

export async function originUrl(ctx: Pick<Platform, 'git'>, root: string): Promise<string | null> {
  const url = await ctx.git(['remote', 'get-url', 'origin'], root)
  if (!url.ok) return null
  const text = url.stdout.trim()
  return text === '' ? null : text
}

/** `origin/dev`-style name of what `origin/HEAD` points at, or `null` when it cannot be resolved. */
export async function defaultRefName(ctx: Pick<Platform, 'git'>, root: string): Promise<string | null> {
  const named = await ctx.git(['symbolic-ref', '--short', DEFAULT_REF], root)
  if (!named.ok) return null
  const name = named.stdout.trim()
  return name === '' ? null : name
}

type RefsCarryingConfig = { readonly ok: true; readonly refs: readonly string[] } | { readonly ok: false }

/** Capped at 20 candidates, each confirmed with `ls-tree` so a branch that later deleted the config is excluded. Git pathspecs use a literal `/`, never `pathOps.join`. */
const MAX_CANDIDATES = 20

export async function refsCarryingConfig(ctx: Pick<Platform, 'git'>, cwd: string): Promise<RefsCarryingConfig> {
  const revList = await ctx.git(['rev-list', '--all', '--max-count=1', '--', CONFIG_PATH], cwd)
  if (!revList.ok) return { ok: false }
  const sha = revList.stdout.trim()
  if (sha === '') return { ok: true, refs: [] }

  const branches = await ctx.git(['branch', '-a', '--contains', sha, '--format=%(refname:short)'], cwd)
  if (!branches.ok) return { ok: false }
  const candidates = branches.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, MAX_CANDIDATES)

  const confirmed: string[] = []
  for (const ref of candidates) {
    const lsTree = await ctx.git(['ls-tree', '--name-only', ref, '--', CONFIG_PATH], cwd)
    if (lsTree.ok && lsTree.stdout.trim() !== '') confirmed.push(ref)
  }
  return { ok: true, refs: confirmed }
}

type PermissionsState = 'missing' | 'empty' | 'populated'

interface SettingsShape {
  readonly permissions?: { readonly allow?: unknown }
}

/** `permissions.allow` absent, unparseable, or unreadable on the default branch all collapse to `missing`. */
export function permissionsStateOf(read: RefRead): PermissionsState {
  if (!read.ok) return 'missing'
  let parsed: SettingsShape
  try {
    parsed = JSON.parse(read.text) as SettingsShape
  } catch {
    return 'missing'
  }
  const allow = parsed?.permissions?.allow
  if (!Array.isArray(allow)) return 'missing'
  return allow.length === 0 ? 'empty' : 'populated'
}
