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
  { name: 'legacy incidents lands on the incidents log', raw: { section: 'incidents', repo: 'r' }, expected: { section: 'logs', log: 'incidents' } },
  { name: 'legacy denials lands on the denials log', raw: { section: 'denials' }, expected: { section: 'logs', log: 'denials' } },
  { name: 'logs without a view reads as audit', raw: { section: 'logs' }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
  { name: 'logs with an unknown view reads as audit', raw: { section: 'logs', log: 'bogus' }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
  { name: 'incidents view drops the audit filter', raw: { section: 'logs', log: 'incidents', repo: 'r', number: 4 }, expected: { section: 'logs', log: 'incidents' } },
  { name: 'a number without a repo is dropped', raw: { section: 'logs', log: 'audit', number: 4 }, expected: { section: 'logs', log: 'audit', repo: null, number: null } },
]

describe('settingsSearchFromRaw', () => {
  it.each(CASES)('$name', ({ raw, expected }) => {
    expect(settingsSearchFromRaw(raw)).toEqual(expected)
  })
})
