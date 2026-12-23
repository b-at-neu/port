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
  it('~~strike~~ becomes strikethrough', () => {
    expect(parseInline('~~strike~~')).toEqual([strike([text('strike')])])
  })

  it('~~del~~ in a sentence', () => {
    expect(parseInline('before ~~del~~ after')).toEqual([text('before '), strike([text('del')]), text(' after')])
  })

  it('unclosed ~~ stays literal', () => {
    expect(parseInline('~~no close')).toEqual([text('~~no close')])
  })

  it('empty ~~ stays literal', () => {
    expect(parseInline('~~~~')).toEqual([text('~~~~')])
  })
})

describe('parseInline — underscore emphasis', () => {
  it('_em_ becomes emphasis', () => {
    expect(parseInline('_em_')).toEqual([em([text('em')])])
  })

  it('__strong__ becomes strong', () => {
    expect(parseInline('__strong__')).toEqual([strong([text('strong')])])
  })

  it('intraword snake_case stays literal', () => {
    expect(parseInline('snake_case')).toEqual([text('snake_case')])
  })

  it('intraword a_b_c stays literal', () => {
    expect(parseInline('a_b_c')).toEqual([text('a_b_c')])
  })

  it('word-boundary _em_ in a sentence', () => {
    expect(parseInline('this _is_ em')).toEqual([text('this '), em([text('is')]), text(' em')])
  })

  it('word-boundary __strong__ in a sentence', () => {
    expect(parseInline('this __is__ strong')).toEqual([text('this '), strong([text('is')]), text(' strong')])
  })
})

describe('parseInline — backslash escape', () => {
  it.each([
    ['\\*', [text('*')]],
    ['\\_', [text('_')]],
    ['\\~', [text('~')]],
    ['\\[', [text('[')]],
  ] as const)('%s escapes to literal', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })

  it('\\a is not an escape — stays literal', () => {
    expect(parseInline('\\a')).toEqual([text('\\a')])
  })

  it('escape before ** breaks the strong delimiter', () => {
    // \* eats the first *, leaving *not bold** which parses as em(not bold) + literal *.
    expect(parseInline('\\**not bold**')).toEqual([text('*'), em([text('not bold')]), text('*')])
  })
})

describe('parseInline — <br> tag', () => {
  it.each([
    ['<br>', [br()]],
    ['<br/>', [br()]],
    ['<br />', [br()]],
    ['<BR>', [br()]],
    ['<BR/>', [br()]],
  ] as const)('%s emits a break node', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })

  it('<br> surrounded by text', () => {
    expect(parseInline('before<br>after')).toEqual([text('before'), br(), text('after')])
  })

  it('<a href="x"> is not a br — stays literal', () => {
    expect(parseInline('<a href="x">')).toEqual([text('<a href="x">')])
  })
})

describe('parseInline — bare autolinks', () => {
  it('https:// bare URL becomes a link', () => {
    expect(parseInline('see https://example.com done')).toEqual([text('see '), link('https://example.com', 'https://example.com'), text(' done')])
  })

  it('trailing period is trimmed from autolink', () => {
    expect(parseInline('https://example.com.')).toEqual([link('https://example.com', 'https://example.com'), text('.')])
  })

  it('trailing comma is trimmed from autolink', () => {
    expect(parseInline('https://example.com,')).toEqual([link('https://example.com', 'https://example.com'), text(',')])
  })

  it('bare URL at the start of string', () => {
    expect(parseInline('https://a.b/c rest')).toEqual([link('https://a.b/c', 'https://a.b/c'), text(' rest')])
  })

  it('intraword https stays literal', () => {
    expect(parseInline('nothttps://example.com')).toEqual([text('nothttps://example.com')])
  })

  it('ftp:// stays literal', () => {
    expect(parseInline('ftp://example.com')).toEqual([text('ftp://example.com')])
  })
})

describe('parseInline — angle autolinks', () => {
  it.each([
    ['<https://example.com>', [link('https://example.com', 'https://example.com')]],
    ['<http://x.y/z>', [link('http://x.y/z', 'http://x.y/z')]],
  ] as const)('%s becomes a link', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })

  it('<mailto:a@b.com> stays literal', () => {
    expect(parseInline('<mailto:a@b.com>')).toEqual([text('<mailto:a@b.com>')])
  })

  it('<ftp://x.y> stays literal', () => {
    expect(parseInline('<ftp://x.y>')).toEqual([text('<ftp://x.y>')])
  })

  it('angle autolink with text around it', () => {
    expect(parseInline('go <https://x.com> now')).toEqual([text('go '), link('https://x.com', 'https://x.com'), text(' now')])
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

describe('parseInline — image nodes', () => {
  function image(alt: string, src: string, href: string | null = null): InlineNode {
    return { kind: 'image', alt, src, href }
  }

  it('![alt](https://…) emits an image node', () => {
    expect(parseInline('![Home](https://example.com/img.png)')).toEqual([image('Home', 'https://example.com/img.png')])
  })

  it('![alt](http://…) is NOT https — stays literal', () => {
    expect(parseInline('![alt](http://example.com/img.png)')).toEqual([text('![alt](http://example.com/img.png)')])
  })

  it('![alt](file://…) stays literal', () => {
    expect(parseInline('![alt](file:///local.png)')).toEqual([text('![alt](file:///local.png)')])
  })

  it('[![alt](https://img)](https://link) emits image node with href', () => {
    expect(parseInline('[![alt](https://img.example.com/a.png)](https://example.com)')).toEqual([
      image('alt', 'https://img.example.com/a.png', 'https://example.com'),
    ])
  })

  it('[![alt](https://img)](http://link) emits image node with href: null (href not https)', () => {
    expect(parseInline('[![alt](https://img.example.com/a.png)](http://example.com)')).toEqual([
      image('alt', 'https://img.example.com/a.png', null),
    ])
  })

  it('<img src="https://…" alt="…"> emits an image node', () => {
    expect(parseInline('<img src="https://example.com/img.png" alt="Caption">')).toEqual([image('Caption', 'https://example.com/img.png')])
  })

  it('<img alt="…" src="https://…"> attributes in reverse order', () => {
    expect(parseInline('<img alt="Caption" src="https://example.com/img.png">')).toEqual([image('Caption', 'https://example.com/img.png')])
  })

  it('<img src="http://…" alt="…"> stays literal (not https)', () => {
    expect(parseInline('<img src="http://example.com/img.png" alt="Caption">')).toEqual([text('Caption')])
  })

  it('<img src="https://…"> with no alt emits image with empty alt', () => {
    expect(parseInline('<img src="https://example.com/img.png">')).toEqual([image('', 'https://example.com/img.png')])
  })

  it('image in a sentence is surrounded by text nodes', () => {
    expect(parseInline('before ![x](https://example.com/x.png) after')).toEqual([
      text('before '),
      image('x', 'https://example.com/x.png'),
      text(' after'),
    ])
  })

  it('InlineMarkdown context (links false): image renders as plain text alt', () => {
    // parseInline does not know about links=false — that is renderInline's job. The parser always emits an image node.
    // This test verifies the node is an image (renderInline will render alt as a span when links===false).
    expect(parseInline('![alt](https://example.com/x.png)')).toEqual([image('alt', 'https://example.com/x.png')])
  })
})

describe('parseInline — unterminated spans stay literal', () => {
  it.each([
    ['* text', [text('* text')]],
    ['** text', [text('** text')]],
    ['~~ text', [text('~~ text')]],
  ] as const)('unclosed %s stays literal', (input, expected) => {
    expect(parseInline(input)).toEqual(expected)
  })

  it('unclosed _ stays literal', () => {
    expect(parseInline('_ text')).toEqual([text('_ text')])
  })

  it('unclosed __ stays literal', () => {
    expect(parseInline('__ text')).toEqual([text('__ text')])
  })
})
