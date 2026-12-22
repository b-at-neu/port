import { describe, expect, it } from 'vitest'
import { parseInline } from '@/renderer/lib/markdown/inline'
import type { InlineNode } from '@/types/markdown'

function text(value: string): InlineNode {
  return { kind: 'text', value }
}

function strong(children: readonly InlineNode[]): InlineNode {
  return { kind: 'strong', children }
}

function em(children: readonly InlineNode[]): InlineNode {
  return { kind: 'emphasis', children }
}

function strike(children: readonly InlineNode[]): InlineNode {
  return { kind: 'strikethrough', children }
}

function br(): InlineNode {
  return { kind: 'break' }
}

function link(linkText: string, href: string): InlineNode {
  return { kind: 'link', text: linkText, href }
}

function code(value: string): InlineNode {
  return { kind: 'code', value }
}

describe('parseInline — strikethrough', () => {
  it.each([
    ['~~strike~~', [strike([text('strike')])]],
    ['before ~~del~~ after', [text('before '), strike([text('del')]), text(' after')]],
    ['unclosed ~~ stays literal', '~~no close', [text('~~no close')]],
    ['empty ~~ stays literal', '~~~~', [text('~~~~')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — underscore emphasis', () => {
  it.each([
    ['_em_', [em([text('em')])]],
    ['__strong__', [strong([text('strong')])]],
    ['intraword snake_case stays literal', 'snake_case', [text('snake_case')]],
    ['intraword a_b_c stays literal', 'a_b_c', [text('a_b_c')]],
    ['word-boundary _em_ in sentence', 'this _is_ em', [text('this '), em([text('is')]), text(' em')]],
    ['word-boundary __strong__ in sentence', 'this __is__ strong', [text('this '), strong([text('is')]), text(' strong')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — backslash escape', () => {
  it.each([
    ['\\* escapes asterisk', '\\*', [text('*')]],
    ['\\_ escapes underscore', '\\_', [text('_')]],
    ['\\~ escapes tilde', '\\~', [text('~')]],
    ['\\[ escapes bracket', '\\[', [text('[')]],
    ['\\a is not an escape', '\\a', [text('\\a')]],
    ['escape prevents strong', '\\**not bold**', [text('*'), strong([text('not bold')])]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — <br> tag', () => {
  it.each([
    ['<br>', [br()]],
    ['<br/>', [br()]],
    ['<br />', [br()]],
    ['<BR>', [br()]],
    ['<BR/>', [br()]],
    ['before<br>after', [text('before'), br(), text('after')]],
    ['<a href="x"> is not a br', '<a href="x">', [text('<a href="x">')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — bare autolinks', () => {
  it.each([
    ['http bare URL', 'see https://example.com done', [text('see '), link('https://example.com', 'https://example.com'), text(' done')]],
    ['http bare URL trims trailing period', 'https://example.com.', [link('https://example.com', 'https://example.com'), text('.')]],
    ['http bare URL trims trailing comma', 'https://example.com,', [link('https://example.com', 'https://example.com'), text(',')]],
    ['http bare URL at start', 'https://a.b/c rest', [link('https://a.b/c', 'https://a.b/c'), text(' rest')]],
    ['intraword https stays literal', 'nothttps://example.com', [text('nothttps://example.com')]],
    ['ftp:// stays literal', 'ftp://example.com', [text('ftp://example.com')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — angle autolinks', () => {
  it.each([
    ['<https://example.com>', [link('https://example.com', 'https://example.com')]],
    ['<http://x.y/z>', [link('http://x.y/z', 'http://x.y/z')]],
    ['<mailto:a@b.com> stays literal', '<mailto:a@b.com>', [text('<mailto:a@b.com>')]],
    ['<ftp://x.y> stays literal', '<ftp://x.y>', [text('<ftp://x.y>')]],
    ['angle with text around', 'go <https://x.com> now', [text('go '), link('https://x.com', 'https://x.com'), text(' now')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})

describe('parseInline — breaks option', () => {
  it('newline becomes break when breaks is true', () => {
    expect(parseInline('line1\nline2', { breaks: true })).toEqual([text('line1'), br(), text('line2')])
  })

  it('newline coalesces into literal when breaks is false', () => {
    expect(parseInline('line1\nline2', { breaks: false })).toEqual([text('line1\nline2')])
  })
})

describe('parseInline — code spans', () => {
  it('`code` renders as code node', () => {
    expect(parseInline('`hello`')).toEqual([code('hello')])
  })
})

describe('parseInline — unterminated spans stay literal', () => {
  it.each([
    ['unclosed *', '* text', [text('* text')]],
    ['unclosed **', '** text', [text('** text')]],
    ['unclosed ~~', '~~ text', [text('~~ text')]],
    ['unclosed _', '_ text', [text('_ text')]],
    ['unclosed __', '__ text', [text('__ text')]],
  ] as const)('%s', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })
})
