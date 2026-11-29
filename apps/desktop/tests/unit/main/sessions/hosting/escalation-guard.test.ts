import { describe, expect, it } from 'vitest'
import { escalationBodyProblem, prCommentBodyFileOf } from '@/main/sessions/hosting/escalation-guard'

const BLOCK = '### D1 — `a.ts`\nours and theirs\n\n| Option | Keeps | Loses |\n|---|---|---|\n| **A take ours** | x | y |\n| **B take theirs** | y | x |\n\n**Recommendation: A** — ok\n'

describe('prCommentBodyFileOf', () => {
  it.each([
    ['gh pr comment 8 --body-file x.md', 'x.md'],
    ['gh pr comment 8 -F x.md', 'x.md'],
    ['gh pr comment 8 --body-file=x.md', 'x.md'],
    ['gh pr comment 8 --body-file ".temp/a b.md"', '.temp/a b.md'],
    ["gh pr comment 8 --body-file '.temp/c.md'", '.temp/c.md'],
    ['gh issue comment 8 --body-file x.md', null],
    ['gh pr edit 8 --body-file x.md', null],
    ['gh pr view 8', null],
    ['gh pr comment 8 --body hi', null],
  ])('%s → %s', (command, expected) => {
    expect(prCommentBodyFileOf(command)).toBe(expected)
  })
})

describe('escalationBodyProblem', () => {
  it('flags the grouped shape', () => {
    expect(escalationBodyProblem('## Pipeline Escalation\n8 need a decision\n\n### D1 — the eight suites this PR deletes\n\n`a.ts`, `b.ts`\n')).toBe(true)
  })

  it('passes a well-formed two-decision body', () => {
    expect(escalationBodyProblem(`## Pipeline Escalation\n2 need a decision\n\n${BLOCK}\n${BLOCK.replace('D1', 'D2')}`)).toBe(false)
  })

  it('passes an escalation with no decision blocks', () => {
    expect(escalationBodyProblem('## Pipeline Escalation\nused all review cycles\n')).toBe(false)
  })

  it('ignores a non-escalation comment containing a D block', () => {
    expect(escalationBodyProblem('## Notes\n\n### D1 — grouped\n')).toBe(false)
  })
})
