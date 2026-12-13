import { describe, expect, it } from 'vitest'
import { readOnlyShell } from '@/main/sessions/hosting/readonly-shell'

describe('readOnlyShell', () => {
  it.each([
    'grep -rn foo apps/',
    "find . -name '*.ts'",
    "rg -n 'a|b' src",
    'grep -rn "x" src | sort | uniq -c',
    'find . \\( -name a -o -name b \\)',
    'git log --oneline -5',
    'git diff HEAD~1 -- src',
    'ls -la 2>/dev/null',
    'ls 2>&1',
    'cat a.ts; wc -l a.ts',
  ])('allows %s', (line) => {
    expect(readOnlyShell(line)).toEqual({ ok: true })
  })

  it.each([
    ['a redirect', 'echo x > file'],
    ['a write command', 'rm -rf x'],
    ['git commit', 'git commit -m x'],
    ['a git global option', 'git -c alias.l=!rm l'],
    ['curl', 'curl http://x'],
    ['command substitution', 'cat $(ls)'],
    ['backticks', 'cat `ls`'],
    ['a variable in double quotes', 'grep "$HOME" x'],
    ['a chained write', 'ls && rm x'],
    ['a pipe into xargs', 'ls | xargs rm'],
    ['find -exec', 'find . -exec rm {} \\;'],
    ['find -delete', 'find . -delete'],
    ['sed -i', 'sed -i s/a/b/ f'],
    ['sort -o', 'sort -o out in'],
    ['sort -o in a cluster', 'sort -uo out in'],
    ['uniq with an output file', 'uniq in out'],
    ['rg --pre', 'rg --pre sh x'],
    ['tree -o', 'tree -o f'],
    ['tail -f', 'tail -f log'],
    ['git diff --output', 'git diff --output=f'],
    ['git grep -O', 'git grep -O x'],
    ['sort abbreviated --output', 'sort --out=f in'],
    ['sort abbreviated --output with a space', 'sort --outp f in'],
    ['sort abbreviated --compress-program', 'sort --compress-prog=sh in'],
    ['tail abbreviated --follow', 'tail --foll log'],
    ['git diff abbreviated --output', 'git diff --out=f'],
    ['git grep -O in a short cluster', 'git grep -nOsh x'],
    ['git grep -O with an attached value', 'git grep -inOcat x'],
    ['git grep abbreviated --open-files-in-pager', 'git grep --open-files=sh x'],
    ['a subshell', '(ls)'],
    ['a background job', 'ls &'],
    ['an input redirect', 'cat < f'],
    ['an env prefix', 'FOO=1 grep x y'],
    ['an absolute path', '/bin/rm x'],
    ['an unterminated quote', "'unterminated"],
    ['a trailing backslash', 'ls \\'],
    ['a leading pipe', '| ls'],
    ['an empty line', ''],
    ['a blank line', '   '],
  ])('denies %s', (_name, line) => {
    const verdict = readOnlyShell(line)
    expect(verdict.ok).toBe(false)
    expect(verdict).toHaveProperty('reason')
  })

  it('denies a non-string command', () => {
    expect(readOnlyShell(undefined)).toMatchObject({ ok: false })
    expect(readOnlyShell(7)).toMatchObject({ ok: false })
  })
})
