import { describe, expect, it } from 'vitest'
import { buildInput, parseStepResult, withBuildSection, type BuildInput } from '@/utils/scope/steps'

const detail = { components: [{ name: 'Gate', role: 'Orders the steps.' }], dataFlow: 'Card to gate.', tradeOffs: [{ choice: 'In memory', because: 'Nothing to migrate.' }] }
const major: BuildInput = { major: true, why: 'Touches the data model.', ...detail }

describe('buildInput', () => {
  it.each([
    ['a major build with all its detail', major],
    ['a build that is not major and has none', { major: false, why: 'A one-line fix.' }],
  ])('accepts %s', (_name, input) => {
    expect(buildInput.safeParse(input).success).toBe(true)
  })

  it.each([
    ['a major build without detail', { major: true, why: 'Big.' }],
    ['a major build with empty components', { major: true, why: 'Big.', ...detail, components: [] }],
    ['a major build missing its trade-offs', { major: true, why: 'Big.', components: detail.components, dataFlow: detail.dataFlow }],
    ['a build that is not major but carries detail', { major: false, why: 'Small.', ...detail }],
  ])('rejects %s', (_name, input) => {
    expect(buildInput.safeParse(input).success).toBe(false)
  })
})

describe('withBuildSection', () => {
  it('appends the section when the body has none', () => {
    const body = withBuildSection('Intro.\n\n## Size\n\n3 files.', major)
    expect(body).toContain('## Size\n\n3 files.\n\n## Build proposal\n\nTouches the data model.')
    expect(body).toContain('### Components')
    expect(body).toContain('### Data flow')
    expect(body).toContain('### Trade-offs')
  })

  it('replaces an existing section up to the next heading', () => {
    const body = withBuildSection('Intro.\n\n## Build proposal\n\nOld.\n\n### Components\n\n- old\n\n## Size\n\n3 files.', major)
    expect(body.match(/## Build proposal/g)).toHaveLength(1)
    expect(body).not.toContain('Old.')
    expect(body).toContain('## Size\n\n3 files.')
  })
})

describe('parseStepResult', () => {
  it('reads a step result back', () => {
    const result = { step: 'build', outcome: 'skipped', note: 'Small.', next: 'Search.' }
    expect(parseStepResult(JSON.stringify(result))).toEqual(result)
  })

  it.each([['text that is not JSON', 'Approved.'], ['JSON of another shape', '{"step":"nope"}']])('returns null for %s', (_name, text) => {
    expect(parseStepResult(text)).toBeNull()
  })
})
