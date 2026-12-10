import { describe, expect, it } from 'vitest'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { createScreenTracker, screenOf } from '@/renderer/app/screen-tracking'

describe('screenOf', () => {
  it.each([
    ['/board', 'board'],
    ['/needs-you', 'needs-you'],
    ['/transcript/abc', 'transcript'],
    ['/settings', 'settings'],
    ['/settings/repositories/x', 'repositories'],
    ['/session', 'session'],
    ['/', null],
    ['/nope', null],
  ])('%s → %s', (pathname, screen) => {
    expect(screenOf(pathname)).toBe(screen)
  })

  it('maps every route that resolves on its own path', () => {
    const redirectOnly: readonly string[] = [ROUTE_IDS.repos, ROUTE_IDS.repo, ROUTE_IDS.audit, ROUTE_IDS.about]
    const resolving = Object.values(ROUTE_IDS).filter((route) => !redirectOnly.includes(route))
    for (const route of resolving) expect(screenOf(route.replace(/\$\w+/g, 'sample')), route).not.toBeNull()
  })
})

describe('createScreenTracker', () => {
  it('sends only when the screen changes and ignores unknown paths', () => {
    const sent: string[] = []
    const track = createScreenTracker((screen) => sent.push(screen))
    track('/board')
    track('/board')
    track('/nope')
    track('/settings')
    track('/board')
    expect(sent).toEqual(['board', 'settings', 'board'])
  })

  it('does not reset the last screen on an unknown path', () => {
    const sent: string[] = []
    const track = createScreenTracker((screen) => sent.push(screen))
    track('/board')
    track('/nope')
    track('/board')
    expect(sent).toEqual(['board'])
  })
})
