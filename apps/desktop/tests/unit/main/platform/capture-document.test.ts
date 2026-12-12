import { describe, expect, it } from 'vitest'
import { allowCaptureRequest, mockupDocument } from '@/main/platform/capture-document'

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

describe('mockupDocument', () => {
  it.each(['light', 'dark'] as const)('wraps the fragment under a CSP with the %s theme', (theme) => {
    const document = mockupDocument('<b id="frag">hi</b>', '.x{}', theme)
    expect(document).toContain(`data-theme="${theme}"`)
    expect(document).toContain('Content-Security-Policy')
    expect(document).toContain('<b id="frag">hi</b>')
    expect(document).toContain('.x{}')
  })
})
