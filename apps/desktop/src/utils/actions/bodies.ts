// No runtime import here, so a layer 1 check can dynamically import this
// file under Node's own type stripping with nothing else to resolve first.
export const GATE_CLEARED_HEADING = '## Gate cleared'
export const CHANGES_REQUESTED_HEADING = '## Changes requested'
export const PIPELINE_ESCALATION_HEADING = '## Pipeline Escalation'

// The single source `observation.ts` and `escalationOf` both import, so a
// cycle-cap reason string never drifts into two separate copies.
export const CYCLE_CAP_ESCALATION_MARKER = 'review cycles reached the cap of'

export const CYCLE_GRANT_LINE = '### Cycle grant'
export const REBASE_DECISIONS_LINE = '### Rebase decisions'

export const REVIEW_GRANT_LINE = '### Review grant'

// A `### Cycle grant`, `### Review grant` or `### Rebase decisions` block, never together; a plain pull-request clear has no body.
export function gateClearedBody(
  route: 'revision' | 'review' | 'implementation' | 'plan',
  by: string,
  opts?: { readonly cycleGrant?: boolean; readonly reviewGrant?: boolean; readonly rebaseDecisions?: readonly { readonly id: string; readonly path: string; readonly letter: string; readonly label: string }[] },
): string | null {
  const target = `back to ${route}.`
  const base = `${GATE_CLEARED_HEADING}\nCleared by @${by} in port: ${target}`
  const decisions = opts?.rebaseDecisions ?? []
  if ((opts?.cycleGrant || opts?.reviewGrant) && decisions.length > 0) throw new Error('a gate-cleared body carries a grant or rebase decisions, never both')
  if (opts?.cycleGrant && opts.reviewGrant) throw new Error('a gate-cleared body carries a cycle grant or a review grant, never both')
  if (opts?.reviewGrant) return `${base}\n\n${REVIEW_GRANT_LINE}\nOne more review of this head; the head-review limit is unchanged.`
  if (decisions.length > 0) {
    const lines = decisions.map((d) => `- ${d.id} \`${d.path}\` — **${d.letter} ${d.label}**`)
    return `${base}\n\n${REBASE_DECISIONS_LINE}\n${lines.join('\n')}`
  }
  if (!opts?.cycleGrant) return route === 'implementation' || route === 'plan' ? base : null
  return `${base}\n\n${CYCLE_GRANT_LINE}\nOne extra review cycle for this PR only; reviewCycleCap is unchanged.`
}

/** The revise comment — FORMATS.md's "Changes requested" shape, verbatim. */
export function changesRequestedBody(headRefOid: string, by: string, note: string, after: 'approval' | 'escalation'): string {
  return `${CHANGES_REQUESTED_HEADING}\nRequested by @${by} on \`${headRefOid}\`, after ${after}:\n\n${note.trim()}`
}

/** Issue comment posted after a manual plan approval. */
export function planApprovedBody(by: string): string {
  return `## Plan approved\nApproved by @${by} in port.`
}

/** Pull request comment posted after an override-to-merge approval. */
export function mergeApprovedBody(by: string): string {
  return `## Approved for merge\nApproved by @${by} in port.`
}
