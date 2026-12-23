import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Markdown } from '@/renderer/components/markdown'

function render(source: string): string {
  const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always', retry: false } } })
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Markdown, { source })))
}

describe('Markdown list items', () => {
  it.each([
    ['nested bullets', '- [ ] **Parent**\n  - child a\n  - child b', 'Parent', '<ul'],
    ['nested checkboxes', '- [ ] Parent\n  - [x] Child', 'Parent', '<li'],
  ])('renders %s after the label row', (_name, source, label, childMarker) => {
    const html = render(source)
    const labelAt = html.indexOf(label)
    const rowEnd = html.indexOf('</div>', labelAt)
    const childAt = html.indexOf(childMarker, html.indexOf('<li') + 1)
    expect(labelAt).toBeGreaterThan(-1)
    expect(rowEnd).toBeGreaterThan(labelAt)
    expect(childAt).toBeGreaterThan(rowEnd)
  })

  it('renders a nested checkbox after the parent row', () => {
    const html = render('- [ ] Parent\n  - [x] Child')
    const checkboxes = html.split('type="checkbox"')
    expect(checkboxes).toHaveLength(3)
    expect(html.lastIndexOf('type="checkbox"')).toBeGreaterThan(html.indexOf('</div>'))
  })

  it('renders a childless checkbox item as a single row', () => {
    const html = render('- [ ] Solo')
    expect(html.split('<div')).toHaveLength(3)
  })

  it('renders plain nested bullets directly inside the item', () => {
    const html = render('- plain\n  - nested')
    expect(html).not.toContain('type="checkbox"')
    expect(html).toContain('</span><ul')
  })
})

describe('Markdown block image', () => {
  it('a paragraph containing only an image is not wrapped in a <p>', () => {
    const html = render('![alt](https://example.com/img.png)')
    // The sole-image paragraph skips the <p> wrapper and renders MarkdownImage directly.
    expect(html).not.toContain('<p')
  })

  it('a paragraph with an image alongside text is wrapped in a <p>', () => {
    const html = render('Some text ![alt](https://example.com/img.png) more text')
    expect(html).toContain('<p')
  })
})
