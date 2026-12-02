import { describe, expect, it } from 'vitest'
import { buildGitignore } from '@/main/repos/adopt/gitignore'

const ALL = '.agents/\n.temp/\n.claude/worktrees/\n'

describe('buildGitignore', () => {
  it('creates the file when there is none', () => {
    expect(buildGitignore(null)).toMatchObject({
      ok: true,
      change: 'create',
      content: `# port\n${ALL}`,
      summary: 'Create `.gitignore` ignoring `.agents/`, `.temp/` and `.claude/worktrees/`',
    })
  })

  it.each([
    ['trailing-slash form', ALL],
    ['bare form', '.agents\n.temp\n.claude/worktrees\n'],
    ['leading-slash form', '/.agents/\n/.temp/\n/.claude/worktrees/\n'],
  ])('leaves %s alone', (_name, existing) => {
    expect(buildGitignore(existing)).toMatchObject({ ok: true, change: 'none', content: existing, summary: '`.gitignore` already ignores port\'s working folders' })
  })

  it('appends only the missing entries, adding a final newline first', () => {
    expect(buildGitignore('node_modules\n.temp/')).toMatchObject({
      change: 'edit',
      content: 'node_modules\n.temp/\n# port\n.agents/\n.claude/worktrees/\n',
      summary: 'Add `.agents/` and `.claude/worktrees/` to `.gitignore`',
    })
  })

  it('keeps CRLF line endings', () => {
    expect(buildGitignore('dist\r\n')).toMatchObject({ content: `dist\r\n# port\r\n${ALL.replaceAll('\n', '\r\n')}` })
  })

  it('never re-adds an entry the repository negated', () => {
    const built = buildGitignore('!.temp/\n')
    expect(built.ok && built.content).toBe('!.temp/\n# port\n.agents/\n.claude/worktrees/\n')
  })

  it.each([
    ['a NUL byte', 'a\0b\n', 'plain text'],
    ['a replacement character', 'a�\n', 'plain text'],
    ['mixed line endings', 'a\r\nb\n', 'mixes Windows and Unix'],
  ])('refuses %s', (_name, existing, reason) => {
    const built = buildGitignore(existing)
    expect(built.ok).toBe(false)
    expect(!built.ok && built.reason).toContain(reason)
  })
})
