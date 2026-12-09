import { describe, expect, it } from 'vitest'
import type { AnalyzeExtra } from '@/types/analyze'
import { isStepPath, readExtras, withExtras } from '@/utils/analyze/extras'
import { PR_FOOTER, prBody } from '@/utils/analyze/pr'

const plugin = (id: string, alwaysOnTokens: number | null = 100): AnalyzeExtra => ({ kind: 'plugin', id, why: 'because -- reasons', surface: 'lsp', tier: 'marketplace', alwaysOnTokens })
const skill = (name: string, replaced = false): AnalyzeExtra => ({ kind: 'skill', name, archetype: 'scaffolder', replaced })

const BODY = prBody('Report')

describe('isStepPath', () => {
  it.each<['plugin' | 'skill', string, boolean]>([
    ['plugin', '.claude/settings.json', true],
    ['plugin', '.claude/settings.local.json', false],
    ['plugin', '.claude/skills/a/SKILL.md', false],
    ['skill', '.claude/skills/scaffold-action/SKILL.md', true],
    ['skill', '.claude/skills/Bad Name/SKILL.md', false],
    ['skill', '.claude/skills/a/../../x/SKILL.md', false],
    ['skill', '.claude/skills/a/other.md', false],
    ['skill', '.claude/settings.json', false],
  ])('%s step on %s is %s', (step, path, expected) => {
    expect(isStepPath(step, path)).toBe(expected)
  })
})

describe('withExtras', () => {
  it('leaves a body byte-identical when nothing was committed', () => {
    expect(withExtras(BODY, [])).toBe(BODY)
  })

  it('inserts the block before the footer and reads it back', () => {
    const body = withExtras(BODY, [plugin('a@m'), skill('s')])
    expect(body.indexOf('port-analyze:extras')).toBeLessThan(body.indexOf(PR_FOOTER))
    expect(body.endsWith(PR_FOOTER + '\n')).toBe(true)
    expect(readExtras(body)).toEqual([plugin('a@m'), skill('s')])
  })

  it('keeps a free-text -- from closing the comment early', () => {
    const body = withExtras(BODY, [plugin('a@m')])
    expect(body.split('-->').length).toBe(3)
    expect(readExtras(body)[0]).toMatchObject({ why: 'because -- reasons' })
  })

  it('merges by key, so a repeated commit replaces rather than duplicates', () => {
    const once = withExtras(BODY, [plugin('a@m', 10)])
    const twice = withExtras(once, [plugin('a@m', 20), plugin('b@m')])
    expect(readExtras(twice)).toEqual([plugin('a@m', 20), plugin('b@m')])
    expect(twice.match(/port-analyze:extras:end/g)).toHaveLength(1)
  })

  it('counts unmeasured plugins separately from the token total', () => {
    const body = withExtras(BODY, [plugin('a@m', 100), plugin('b@m', 50), plugin('c@m', null)])
    expect(body).toContain('150 tokens')
    expect(body).toContain('1 unmeasured')
  })
})

describe('readExtras', () => {
  it.each([['no block', 'plain'], ['a corrupt block', '<!-- port-analyze:extras {nope} -->\n<!-- port-analyze:extras:end -->']])('reads nothing from %s', (_name, body) => {
    expect(readExtras(body)).toEqual([])
  })
})
