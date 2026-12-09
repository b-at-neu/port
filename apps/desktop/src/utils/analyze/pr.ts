// Pure text for the analyze pull request: its title, commit message and body footer, and the `docs.*`-only config patch.
import type { DocKind } from '@/types/analyze'

export const PR_FOOTER = "\n\n---\nOpened by port's analyze flow. Review and merge it yourself; port never merges this PR."

export function prTitle(kinds: readonly DocKind[], rerun: boolean): string {
  const verb = rerun ? 'Update' : 'Add'
  return kinds.length > 1 ? `${verb} engineering and design standards` : `${verb} ${kinds[0] === 'design' ? 'design' : 'engineering'} standards`
}

export function commitMessage(rerun: boolean): string {
  return `#0 ${rerun ? 'update' : 'add'} engineering standards from analyze`
}

export const prBody = (report: string): string => `${report.trimEnd()}${PR_FOOTER}\n`

/** The body of a finding's ticket: the agent's text, then where it was observed. */
export function findingBody(item: { readonly rule: string; readonly paths: readonly string[]; readonly body: string }, pr: { readonly number: number; readonly url: string } | null): string {
  const lines = [item.body.trimEnd(), '', `Rule: ${item.rule}`, 'Observed in:', ...item.paths.map((path) => `- \`${path}\``)]
  if (pr !== null) lines.push('', `Found by analyze, see ${pr.url}.`)
  return `${lines.join('\n')}\n`
}

export type DocsPatch = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

/** Sets `docs.engineering` and, when given, `docs.design`; no other key is touched. */
export function withDocs(configText: string, docs: { readonly engineering: string; readonly design: string | null }): DocsPatch {
  let parsed: unknown
  try {
    parsed = JSON.parse(configText)
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, message: 'the file is not a JSON object' }
  const config = parsed as Record<string, unknown>
  const existing = typeof config['docs'] === 'object' && config['docs'] !== null && !Array.isArray(config['docs']) ? (config['docs'] as Record<string, unknown>) : {}
  config['docs'] = { ...existing, engineering: docs.engineering, ...(docs.design !== null ? { design: docs.design } : {}) }
  return { ok: true, text: `${JSON.stringify(config, null, 2)}\n` }
}
