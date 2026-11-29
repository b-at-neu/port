import { describe, expect, it } from 'vitest'
import { descriptionOf, itemKey, keyPattern, keyToken, parseDescription, patternFlags, tokenPattern, ticketKey } from '@/utils/tickets/key'

const matchNumber = (prefix: string, source: string, text: string): number | null => {
  const match = new RegExp(`^${source}$`, patternFlags(prefix)).exec(text)
  return match === null ? null : Number(match[1])
}

describe('ticketKey / itemKey / keyToken', () => {
  it.each([
    { prefix: '#', key: '#729', token: '729' },
    { prefix: 'ENG', key: 'ENG-729', token: 'ENG-729' },
  ])('renders $prefix as $key, with token $token', ({ prefix, key, token }) => {
    expect(ticketKey(prefix, 729)).toBe(key)
    expect(itemKey(prefix, 'issue', 729)).toBe(key)
    expect(keyToken(prefix, 'issue', 729)).toBe(token)
  })

  it('keeps a pull request GitHub-shaped under any prefix', () => {
    expect(itemKey('ENG', 'pull-request', 40)).toBe('#40')
    expect(keyToken('ENG', 'pull-request', 40)).toBe('40')
  })

  it('renders the generic form for copy that names no number', () => {
    expect(ticketKey('#', 'N')).toBe('#N')
    expect(ticketKey('ENG', 'N')).toBe('ENG-N')
  })
})

describe('keyPattern / tokenPattern', () => {
  it('matches `#N` and a bare number under `#`, case-sensitively', () => {
    expect(matchNumber('#', keyPattern('#'), '#12')).toBe(12)
    expect(matchNumber('#', tokenPattern('#'), '12')).toBe(12)
    expect(matchNumber('#', keyPattern('#'), 'ENG-12')).toBeNull()
  })

  it('matches `ENG-N` under ENG in either case, and never a bare number', () => {
    expect(matchNumber('ENG', keyPattern('ENG'), 'ENG-12')).toBe(12)
    expect(matchNumber('ENG', keyPattern('ENG'), 'eng-12')).toBe(12)
    expect(matchNumber('ENG', tokenPattern('ENG'), 'ENG-12')).toBe(12)
    expect(matchNumber('ENG', tokenPattern('ENG'), '12')).toBeNull()
    expect(matchNumber('ENG', keyPattern('ENG'), '#12')).toBeNull()
  })

  it('uses the `i` flag only for a custom prefix', () => {
    expect(patternFlags('#')).toBe('')
    expect(patternFlags('ENG')).toBe('i')
  })
})

describe('descriptionOf / parseDescription', () => {
  it.each([
    { prefix: '#', agent: 'impl', description: 'impl #12' },
    { prefix: 'ENG', agent: 'impl', description: 'impl ENG-12' },
    { prefix: 'ENG', agent: 'plan', description: 'plan ENG-12' },
  ])('round-trips $description', ({ prefix, agent, description }) => {
    expect(descriptionOf(prefix, agent, 12)).toBe(description)
    expect(parseDescription(prefix, description)).toEqual({ agent, number: 12 })
  })

  it('keeps review and revise on the pull request number under ENG', () => {
    expect(descriptionOf('ENG', 'review', 40)).toBe('review #40')
    expect(descriptionOf('ENG', 'revise', 40)).toBe('revise #40')
    expect(parseDescription('ENG', 'review #40')).toEqual({ agent: 'review', number: 40 })
  })

  it.each([
    ['#', 'impl #0'],
    ['ENG', 'impl ENG-0'],
    ['ENG', 'impl #12'],
    ['#', 'impl ENG-12'],
    ['#', 'impl'],
    ['#', 'Impl #12'],
    ['#', 'impl #12 extra'],
  ])('rejects %s %j', (prefix, text) => {
    expect(parseDescription(prefix, text)).toBeNull()
  })
})
