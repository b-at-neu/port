import { describe, expect, it } from 'vitest'
import { stripGitHubHtml } from '@/renderer/lib/markdown/html'

describe('stripGitHubHtml', () => {
  it.each([
    ['removes an inline HTML comment', 'before <!-- comment --> after', 'before  after'],
    ['removes a multiline HTML comment', 'a\n<!-- multi\nline\ncomment -->\nb', 'a\n\nb'],
    ['removes multiple comments', '<!-- one --> text <!-- two -->', ' text '],
    ['removes details opening tag', '<details>body</details>', 'body'],
    ['removes details opening tag with attributes', '<details open>body</details>', 'body'],
    ['removes summary tags, keeps inner text', '<summary>Title</summary>\ncontent', 'Title\ncontent'],
    ['removes summary with attributes', '<summary class="x">Title</summary>', 'Title'],
    ['case-insensitive tag removal', '<DETAILS>body</DETAILS>', 'body'],
    ['leaves <br> untouched', 'line1<br>line2', 'line1<br>line2'],
    ['leaves <br/> untouched', 'line1<br/>line2', 'line1<br/>line2'],
    ['leaves http autolinks untouched', 'see https://example.com for details', 'see https://example.com for details'],
    ['leaves angle autolinks untouched', 'visit <https://example.com>', 'visit <https://example.com>'],
    ['removes comment that contains angle brackets', '<!-- <details> -->', ''],
    ['handles no HTML to strip', 'plain text', 'plain text'],
    ['handles empty string', '', ''],
  ] as const)('%s', (_label, input, expected) => {
    expect(stripGitHubHtml(input)).toBe(expected)
  })
})
