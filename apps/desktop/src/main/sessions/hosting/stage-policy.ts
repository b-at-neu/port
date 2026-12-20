// Pure routing for a stage session's `canUseTool`: every tool of the app's own `port` server is always allowed, `AskUserQuestion`/`ExitPlanMode` always pause, an edit under `sessionRequiredPaths` or on the worktree's own edit allowlist pauses as protected, and everything else the repository's own allowlist did not already auto-approve is denied at once.
import type { PathOps } from '@/types/platform'
import type { StagePolicyDecision } from '@/types/hosting'
import { PORT_TOOLS } from '@/main/sessions/hosting/handback-tools'
import { STAGE_CARDS } from '@/main/sessions/hosting/present-plan-tool'
import { invalidCardMessage, validateCardInput } from '@/utils/flow/cards'

/** `**` is any depth, `*` is one path segment, anything else is escaped. */
export function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*'
      i++
    } else if (c === '*') {
      re += '[^/]*'
    } else {
      re += (c ?? '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${re}$`)
}

export const STAGE_DENY_MESSAGE = "This tool call isn't on this repository's allowlist, so port denied it. Carry on without it, or call `report_blocked` naming the exact call."

export interface StagePolicyParams {
  readonly cwd: string
  readonly sessionRequiredPaths: readonly string[]
  /** Edit globs the worktree's own settings already allow; one that still reaches `canUseTool` is a Claude Code safety check, so it pauses rather than denies. */
  readonly editAllow: readonly string[]
  readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom' | 'toPosix'>
}

export const EDIT_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
export const INTERACTION_TOOLS: ReadonlySet<string> = new Set(['AskUserQuestion', 'ExitPlanMode'])

/** Reads `file_path` (or `notebook_path`, for `NotebookEdit`) off an edit-shaped `input` — `null` for anything else or a non-string value. */
export function editPathOf(toolName: string, input: Readonly<Record<string, unknown>>): string | null {
  const raw = toolName === 'NotebookEdit' ? input.notebook_path : input.file_path
  return typeof raw === 'string' && raw.length > 0 ? raw : null
}

/** The worktree-relative posix path of `rawPath`, or `null` when it lies outside `cwd` — the one key shared by the policy and the explain tool. */
export function worktreeRelPath(cwd: string, rawPath: string, pathOps: Pick<PathOps, 'contains' | 'resolveFrom' | 'toPosix'>): string | null {
  const resolved = pathOps.resolveFrom(cwd, rawPath)
  if (!pathOps.contains(cwd, resolved)) return null
  return pathOps.toPosix(resolved).slice(pathOps.toPosix(cwd).length + 1)
}

export function explainFirstMessage(relPath: string): string {
  return `This file is protected. Call \`explain_protected_edit\` with path \`${relPath}\` and one or two sentences on why this ticket needs the edit, then retry the same edit.`
}

/** `stagePolicy({ cwd, sessionRequiredPaths, editAllow, pathOps })` returns the one function a stage session's `canUseTool` consults first. The fail direction is deny — an unrecognized edit shape is never paused, since a pause stalls a slot until an operator notices, and a path outside `cwd` is never protected-ask, since the worktree is the stage's whole world. A protected edit with no recorded reason (`explained`) is denied with the explain-first message, outside the denial ledger. */
export function stagePolicy(params: StagePolicyParams): (toolName: string, input: Readonly<Record<string, unknown>>, explained: (relPath: string) => boolean) => StagePolicyDecision {
  return (toolName, input, explained) => {
    const card = STAGE_CARDS[toolName]
    if (card !== undefined) {
      const validated = validateCardInput(card.kind, input)
      if (!validated.ok) return { kind: 'deny', message: invalidCardMessage(toolName.slice(toolName.lastIndexOf('__') + 2), validated.problems), ledger: false }
      return { kind: 'ask', protectedPath: null }
    }

    if (PORT_TOOLS.has(toolName)) return { kind: 'allow' }

    if (INTERACTION_TOOLS.has(toolName)) return { kind: 'ask', protectedPath: null }

    if (EDIT_TOOLS.has(toolName)) {
      const rawPath = editPathOf(toolName, input)
      if (rawPath === null) return { kind: 'deny', message: STAGE_DENY_MESSAGE }
      const relPath = worktreeRelPath(params.cwd, rawPath, params.pathOps)
      if (relPath === null) return { kind: 'deny', message: STAGE_DENY_MESSAGE }
      const protectedEdit = params.sessionRequiredPaths.some((glob) => globToRegExp(glob).test(relPath)) || params.editAllow.some((glob) => globToRegExp(glob).test(relPath))
      if (!protectedEdit) return { kind: 'deny', message: STAGE_DENY_MESSAGE }
      if (!explained(relPath)) return { kind: 'deny', message: explainFirstMessage(relPath), ledger: false }
      return { kind: 'ask', protectedPath: relPath }
    }

    return { kind: 'deny', message: STAGE_DENY_MESSAGE }
  }
}
