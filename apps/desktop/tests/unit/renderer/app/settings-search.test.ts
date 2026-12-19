import { describe, expect, it } from 'vitest'
import { settingsSearchFromRaw } from '@/renderer/app/routes'

const CASES: readonly { readonly name: string; readonly raw: Record<string, unknown>; readonly expected: unknown }[] = [
  { name: 'absent section reads as general', raw: {}, expected: { section: 'general' } },
  { name: 'unknown section reads as general', raw: { section: 'nonsense' }, expected: { section: 'general' } },
  { name: 'a prototype key is not a section', raw: { section: 'constructor' }, expected: { section: 'general' } },
  { name: 'a current section passes through and drops stray params', raw: { section: 'connections', log: 'denials', repo: 'r', number: 4 }, expected: { section: 'connections' } },
  { name: 'legacy pipeline lands on general', raw: { section: 'pipeline' }, expected: { section: 'general' } },
  { name: 'legacy about lands on connections', raw: { section: 'about' }, expected: { section: 'connections' } },
  { name: 'legacy audit lands on the audit log and keeps its filter', raw: { section: 'audit', repo: 'r', number: 4 }, expected: { section: 'logs', log: 'audit', repo: 'r', number: 4 } },
  { name: 'legacy incidents lands on the incidents log and keeps its repository', raw: { section: 'incidents', repo: 'r' }, expected: { section: 'logs', log: 'incidents', repo: 'r' } },
  { name: 'legacy denials lands on the denials log with its defaults', raw: { section: 'denials' }, expected: { section: 'logs', log: 'denials', repo: null, group: 'rule', sort: 'count' } },
  { name: 'logs without a view reads as audit', raw: { section: 'logs' }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
  { name: 'logs with an unknown view reads as audit', raw: { section: 'logs', log: 'bogus' }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
  { name: 'incidents view keeps the repository and drops the ticket number', raw: { section: 'logs', log: 'incidents', repo: 'r', number: 4 }, expected: { section: 'logs', log: 'incidents', repo: 'r' } },
  { name: 'worktrees view keeps the repository', raw: { section: 'logs', log: 'worktrees', repo: 'r', number: 4 }, expected: { section: 'logs', log: 'worktrees', repo: 'r' } },
  { name: 'worktrees view without a repository reads as every repository', raw: { section: 'logs', log: 'worktrees' }, expected: { section: 'logs', log: 'worktrees', repo: null } },
  { name: 'denials view keeps its repository, grouping and sort', raw: { section: 'logs', log: 'denials', repo: 'r', group: 'actor', sort: 'lastSeen' }, expected: { section: 'logs', log: 'denials', repo: 'r', group: 'actor', sort: 'lastSeen' } },
  { name: 'denials view reads unknown grouping and sort as the defaults', raw: { section: 'logs', log: 'denials', group: 'bogus', sort: 'bogus' }, expected: { section: 'logs', log: 'denials', repo: null, group: 'rule', sort: 'count' } },
  { name: 'grouping applies to denials only', raw: { section: 'logs', log: 'worktrees', group: 'actor', sort: 'lastSeen' }, expected: { section: 'logs', log: 'worktrees', repo: null } },
  { name: 'repositories keeps the repository to scroll to', raw: { section: 'repositories', repo: 'r', number: 4 }, expected: { section: 'repositories', repo: 'r' } },
  { name: 'a number without a repo is dropped', raw: { section: 'logs', log: 'audit', number: 4 }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
]

describe('settingsSearchFromRaw', () => {
  it.each(CASES)('$name', ({ raw, expected }) => {
    expect(settingsSearchFromRaw(raw)).toEqual(expected)
  })
})
