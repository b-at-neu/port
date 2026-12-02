import { listPaths } from '@/main/repos/adopt/file'
import type { FileBuild } from '@/types/adoption'

export const GITIGNORE_PATH = '.gitignore'

const ENTRIES = ['.agents/', '.temp/', '.claude/worktrees/'] as const

const yourself = `Add ${listPaths(ENTRIES)} yourself.`

const refuse = (reason: string): FileBuild => ({ ok: false, path: GITIGNORE_PATH, reason })

const bare = (line: string): string => line.replace(/^\//, '').replace(/\/$/, '')

/** Appends the working folders port needs ignored, never touching a line the repository wrote. */
export function buildGitignore(existing: string | null): FileBuild {
  if (existing === null) {
    return {
      ok: true,
      path: GITIGNORE_PATH,
      content: `# port\n${ENTRIES.join('\n')}\n`,
      change: 'create',
      summary: `Create \`${GITIGNORE_PATH}\` ignoring ${listPaths(ENTRIES)}`,
    }
  }
  if (existing.includes('\0') || existing.includes('�')) return refuse(`\`${GITIGNORE_PATH}\` isn't plain text, so port won't edit it. ${yourself}`)
  const crlf = existing.includes('\r\n')
  if (crlf && /(^|[^\r])\n/.test(existing)) return refuse(`\`${GITIGNORE_PATH}\` mixes Windows and Unix line endings, so port won't edit it. ${yourself}`)

  const lines = existing.split(/\r?\n/).map((line) => line.trim())
  const missing = ENTRIES.filter((entry) => !lines.some((line) => bare(line) === bare(entry) || bare(line) === `!${bare(entry)}`))
  if (missing.length === 0) return { ok: true, path: GITIGNORE_PATH, content: existing, change: 'none', summary: `\`${GITIGNORE_PATH}\` already ignores port's working folders` }

  const eol = crlf ? '\r\n' : '\n'
  const lead = existing === '' || existing.endsWith('\n') ? '' : eol
  return {
    ok: true,
    path: GITIGNORE_PATH,
    content: `${existing}${lead}# port${eol}${missing.join(eol)}${eol}`,
    change: 'edit',
    summary: `Add ${listPaths(missing)} to \`${GITIGNORE_PATH}\``,
  }
}
