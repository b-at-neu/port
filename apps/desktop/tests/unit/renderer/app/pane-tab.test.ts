import { describe, expect, it } from 'vitest'
import { paneTabOf, sessionSearchFromRaw } from '@/renderer/app/routes'

describe('paneTabOf', () => {
  it('reads the three tabs and maps the legacy changes value to files', () => {
    expect(paneTabOf('activity')).toBe('activity')
    expect(paneTabOf('files')).toBe('files')
    expect(paneTabOf('changes')).toBe('files')
    expect(paneTabOf('checks')).toBe('checks')
  })

  it('falls back to activity for anything unknown', () => {
    expect(paneTabOf(undefined)).toBe('activity')
    expect(paneTabOf('bogus')).toBe('activity')
    expect(paneTabOf(3)).toBe('activity')
  })
})

describe('sessionSearchFromRaw', () => {
  it('always carries a pane tab', () => {
    expect(sessionSearchFromRaw({})).toEqual({ key: null, pane: 'activity' })
    expect(sessionSearchFromRaw({ key: 'k', pane: 'changes' })).toEqual({ key: 'k', pane: 'files' })
  })
})
