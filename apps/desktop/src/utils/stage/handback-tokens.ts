// The closed hand-back vocabulary and its argument rules, shared by the pipeline's refusal check and the app's own hand-back tool; `bundle.test.ts` pins the agent prompts against it.
import type { StageMode } from '@/types/stage-labels'

type Tokens = readonly [string, ...string[]]

/** The closed vocabulary of tokens each mode may end with — pinned both directions against the bundled agents by `desktop-stage-labels`. */
export const HANDBACK_TOKENS: Readonly<Record<StageMode, Tokens>> = {
  plan: ['plan-written', 'needs-stronger-model'],
  impl: ['pr-opened'],
  review: ['approved', 'needs-revision', 'checks-pending', 'rebase-required', 'head-moved'],
  revise: ['revised', 'escalated'],
  refresh: ['refreshed', 'escalated'],
}

/** A pull request number, with or without a leading hash; nothing else. */
export function pullRequestNumberOf(arg: string | null): number | null {
  if (arg === null) return null
  const match = /^#?(\d+)$/.exec(arg)
  if (match === null) return null
  const parsed = Number(match[1])
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/** Why `arg` cannot go with `token` in `mode`, or `null` when it can; every other arg is free. */
export function handbackArgProblem(mode: StageMode, token: string, arg: string | null): string | null {
  if (mode === 'plan' && token === 'needs-stronger-model' && (arg === null || arg.trim() === '')) return 'needs-stronger-model needs a one-line reason as arg'
  if (mode === 'impl' && pullRequestNumberOf(arg) === null) return 'pr-opened needs the pull request number as arg, for example #123'
  if (mode === 'refresh' && token === 'refreshed' && arg !== 'clean' && arg !== 'resolved') return 'refreshed needs arg clean or resolved'
  return null
}
