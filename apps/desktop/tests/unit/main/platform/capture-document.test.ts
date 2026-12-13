import { describe, expect, it } from 'vitest'
import { allowCaptureRequest, mockupDocument, overflowFailure } from '@/main/platform/capture-document'

describe('allowCaptureRequest', () => {
  it.each([
    ['data:text/html;charset=utf-8,x', true],
    ['https://example.test/a.png', false],
    ['http://localhost:3000/', false],
    ['file:///etc/passwd', false],
    ['blob:https://example.test/id', false],
  ])('%s', (url, allowed) => {
    expect(allowCaptureRequest(url)).toBe(allowed)
  })
})

describe('overflowFailure', () => {
  const fit = { contentWidth: 1200, contentHeight: 800, viewportWidth: 1200, viewportHeight: 800 }
  it.each([
    ['fits', fit, false, null],
    ['one pixel too wide', { ...fit, contentWidth: 1201 }, false, 'sideways'],
    ['too tall', { ...fit, contentHeight: 1130 }, false, 'vertically'],
    ['too tall on a scrolling screen', { ...fit, contentHeight: 1130 }, true, null],
    ['too wide on a scrolling screen', { ...fit, contentWidth: 1500 }, true, 'sideways'],
  ])('%s', (_name, metrics, scrolls, expected) => {
    const failure = overflowFailure(metrics, scrolls)
    if (expected === null) expect(failure).toBeNull()
    else expect(failure).toContain(expected)
  })
})

describe('mockupDocument', () => {
  it.each(['light', 'dark'] as const)('wraps the fragment under a CSP with the %s theme', (theme) => {
    const document = mockupDocument('<b id="frag">hi</b>', '.x{}', theme)
    expect(document).toContain(`data-theme="${theme}"`)
    expect(document).toContain('Content-Security-Policy')
    expect(document).toContain('<b id="frag">hi</b>')
    expect(document).toContain('.x{}')
  })
})
