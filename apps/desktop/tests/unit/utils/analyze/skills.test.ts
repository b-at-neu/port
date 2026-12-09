import { describe, expect, it } from 'vitest'
import { checkSkill } from '@/utils/analyze/skills'

const file = (frontmatter: string): string => `---\n${frontmatter}\n---\n\nBody\n`

describe('checkSkill', () => {
  const clean = { name: 'scaffold-action', archetype: 'scaffolder' as const, content: file('name: scaffold-action\ndescription: Use when adding an action.\nallowed-tools: Read, Grep, Glob, Write, Edit') }

  it('accepts a well-formed skill', () => {
    expect(checkSkill(clean)).toEqual([])
  })

  it.each<[string, Parameters<typeof checkSkill>[0], number]>([
    ['no frontmatter', { ...clean, content: 'Body only' }, 1],
    ['a name that is not the directory', { ...clean, name: 'other' }, 1],
    ['an empty description', { ...clean, content: file('name: scaffold-action\ndescription:\nallowed-tools: Read') }, 1],
    ['a missing allowed-tools', { ...clean, content: file('name: scaffold-action\ndescription: d') }, 1],
    ['an auditor allowed to edit', { ...clean, archetype: 'auditor', content: file('name: scaffold-action\ndescription: d\nallowed-tools: Read, Write') }, 1],
  ])('names the problem with %s', (_name, proposal, count) => {
    expect(checkSkill(proposal)).toHaveLength(count)
  })

  it('reads quoted frontmatter values', () => {
    expect(checkSkill({ ...clean, content: file('name: "scaffold-action"\ndescription: \'d\'\nallowed-tools: Read') })).toEqual([])
  })
})
