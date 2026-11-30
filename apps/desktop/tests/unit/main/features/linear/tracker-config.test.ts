import { describe, expect, it } from 'vitest'
import { linearConnectBranch, mergeTrackerConfig } from '@/main/features/linear/tracker-config'

describe('linearConnectBranch', () => {
  it.each([
    ['ENG', 'linear/connect-eng'],
    ['Gad1', 'linear/connect-gad1'],
  ])('%s becomes %s', (key, branch) => {
    expect(linearConnectBranch(key)).toBe(branch)
  })
})

describe('mergeTrackerConfig', () => {
  const base = { repo: 'acme/widgets', ticketPrefix: 'WID' }
  const merge = (config: unknown, teamKey = 'ENG') => mergeTrackerConfig({ configText: typeof config === 'string' ? config : JSON.stringify(config), teamKey })

  it.each(['not json', '[]', 'null', '3'])('reads %j as unparseable', (text) => {
    expect(merge(text)).toEqual({ kind: 'unparseable' })
  })

  it('reports an already-set pair', () => {
    expect(merge({ ...base, tracker: 'linear', ticketPrefix: 'ENG' })).toEqual({ kind: 'already-set' })
  })

  it('adds tracker and replaces the prefix, keeping every other key in order', () => {
    const result = merge({ repo: 'acme/widgets', ticketPrefix: 'WID', extra: 1 })
    expect(result.kind).toBe('files')
    if (result.kind !== 'files') return
    const content = result.files[0]?.content ?? ''
    expect(content.endsWith('\n')).toBe(true)
    const parsed = JSON.parse(content) as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['repo', 'ticketPrefix', 'extra', 'tracker'])
    expect(parsed).toMatchObject({ tracker: 'linear', ticketPrefix: 'ENG', extra: 1 })
  })

  it('refuses a team key the schema rejects', () => {
    expect(merge(base, 'bad key')).toMatchObject({ kind: 'invalid' })
  })
})
