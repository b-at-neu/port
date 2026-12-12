// Pure rules for the analyze flow: where its two documents live, which paths are safe to write, the tier markers on rule lines, and the run's branch name.
import type { DocKind } from '@/types/analyze'

export const DEFAULT_ENGINEERING_PATH = 'docs/ENGINEERING.md'

export const TIERS = ['observed', 'decided', 'proposed'] as const

export type Tier = (typeof TIERS)[number]

export type TierCounts = Readonly<Record<Tier, number>>

const TRAILING_MARKER = / \{(observed|decided|proposed)\}[ \t]*$/

export function isSafeDocPath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.includes('\\') || !path.endsWith('.md')) return false
  const segments = path.split('/')
  if (segments.some((segment) => segment === '' || segment === '..' || segment === '.')) return false
  return segments[0] !== '.claude' && segments[0] !== '.git'
}

function dirOf(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash + 1)
}

/** The configured path, otherwise the default; the design document sits beside the engineering one. */
export function docTargets(docs: { readonly engineering: string | null; readonly design: string | null } | undefined): Readonly<Record<DocKind, string>> {
  const engineering = docs?.engineering ?? DEFAULT_ENGINEERING_PATH
  return { engineering, design: docs?.design ?? `${dirOf(engineering)}DESIGN.md` }
}

export function countTiers(text: string): TierCounts {
  const counts: Record<Tier, number> = { observed: 0, decided: 0, proposed: 0 }
  for (const line of text.split('\n')) {
    const match = TRAILING_MARKER.exec(line)
    if (match?.[1] !== undefined) counts[match[1] as Tier] += 1
  }
  return counts
}

export function stripTiers(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(TRAILING_MARKER, ''))
    .join('\n')
}

/** Swaps each trailing marker for an inline code span so a rendered preview shows the tier. */
export function previewTiers(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(TRAILING_MARKER, (_whole, tier: string) => ` \`${tier}\``))
    .join('\n')
}

/** `port/analyze-<date>`, suffixed `-2`, `-3` … until the name is free locally and on the remote. */
export function pickAnalyzeBranch(date: string, taken: readonly string[]): string {
  const base = `port/analyze-${date}`
  if (!taken.includes(base)) return base
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${String(n)}`
    if (!taken.includes(candidate)) return candidate
  }
}
