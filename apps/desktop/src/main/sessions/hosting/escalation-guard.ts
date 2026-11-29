// Pure: recognises a `gh pr comment --body-file` post of an escalation whose rebase decisions the app can't read.
import { PIPELINE_ESCALATION_HEADING } from '@/utils/actions/bodies'
import { rebaseDecisionsOf } from '@/utils/actions/decide'

export const ESCALATION_BODY_GUARD_MESSAGE =
  "This escalation's ### D<n> blocks can't be read, so the operator couldn't answer it. Give every ambiguous hunk its own ### D<n> — `path` block with one path in the heading — never group several files into one decision — then post it again."

const PR_COMMENT = /\bgh\s+pr\s+comment\b/
const BODY_FILE_FLAG = /(?:^|\s)(?:--body-file|-F)(?:=|\s+)("[^"]*"|'[^']*'|\S+)/

/** The file a `gh pr comment --body-file <f>` (or `-F <f>`) command posts, or `null` for any other command. */
export function prCommentBodyFileOf(command: string): string | null {
  if (!PR_COMMENT.test(command)) return null
  const raw = BODY_FILE_FLAG.exec(command)?.[1]
  if (raw === undefined) return null
  return raw.replace(/^(["'])(.*)\1$/, '$2')
}

/** True only for an escalation comment carrying `### D<n>` blocks that `rebaseDecisionsOf` can't read. */
export function escalationBodyProblem(body: string): boolean {
  return body.startsWith(PIPELINE_ESCALATION_HEADING) && rebaseDecisionsOf(body) === 'unparseable'
}
