import { describe, expect, it } from 'vitest'
import { resolveDisplayVocabulary, withTrackerDefaults } from '@/utils/labels/display'

const namesOf = (input: Parameters<typeof resolveDisplayVocabulary>[0]): string[] => resolveDisplayVocabulary(input).labels.map((label) => label.name)

describe('resolveDisplayVocabulary default casing', () => {
  it.each([
    ['github', ['port', 'needs you', 'planning', 'implementing', 'reviewing', 'revising', 'approved']],
    [undefined, ['port', 'needs you', 'planning', 'implementing', 'reviewing', 'revising', 'approved']],
    ['linear', ['Port', 'Needs you', 'Planning', 'Implementing', 'Reviewing', 'Revising', 'Approved']],
  ] as const)('a %s repository gets %j', (tracker, expected) => {
    expect(namesOf({ tracker })).toEqual(expected)
  })

  it('keeps a Linear config override verbatim', () => {
    expect(namesOf({ tracker: 'linear', labels: { port: 'pipeline' } })[0]).toBe('pipeline')
  })
})

describe('withTrackerDefaults', () => {
  const github = resolveDisplayVocabulary({ labels: { port: 'pipeline' } })

  it('leaves a GitHub vocabulary unchanged', () => {
    expect(withTrackerDefaults(github, 'github')).toBe(github)
  })

  it('capitalises default names for Linear and keeps overrides', () => {
    const names = withTrackerDefaults(github, 'linear').labels.map((label) => label.name)
    expect(names).toEqual(['pipeline', 'Needs you', 'Planning', 'Implementing', 'Reviewing', 'Revising', 'Approved'])
  })

  it('matches resolving for Linear directly', () => {
    expect(withTrackerDefaults(resolveDisplayVocabulary({}), 'linear')).toEqual(resolveDisplayVocabulary({ tracker: 'linear' }))
  })
})
