import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@/renderer/lib/markdown/block'
import type { BlockNode, InlineNode } from '@/types/markdown'

function paragraph(inline: readonly InlineNode[]): BlockNode {
  return { kind: 'paragraph', inline }
}

function text(value: string): InlineNode {
  return { kind: 'text', value }
}

function br(): InlineNode {
  return { kind: 'break' }
}

describe('parseMarkdown — + bullets', () => {
  it('+ bullet parses as unordered list', () => {
    const result = parseMarkdown('+ first\n+ second')
    expect(result).toHaveLength(1)
    const node = result[0]
    expect(node?.kind).toBe('list')
    if (node?.kind !== 'list') return
    expect(node.ordered).toBe(false)
    expect(node.items).toHaveLength(2)
    expect(node.items[0]?.inline).toEqual([text('first')])
    expect(node.items[1]?.inline).toEqual([text('second')])
  })

  it('- and + bullets parse together as one list', () => {
    const result = parseMarkdown('- one\n+ two')
    expect(result).toHaveLength(1)
    expect(result[0]?.kind).toBe('list')
  })
})

describe('parseMarkdown — indented fences', () => {
  it('fence with up to 3 leading spaces is a code block', () => {
    const result = parseMarkdown('   ```\n   code line\n   ```')
    expect(result).toHaveLength(1)
    const node = result[0]
    expect(node?.kind).toBe('code')
    if (node?.kind !== 'code') return
    expect(node.code).toBe('code line')
  })

  it('fence with 4 leading spaces is NOT a code block (stays paragraph)', () => {
    const result = parseMarkdown('    ```\n    code line\n    ```')
    // 4+ leading spaces is an indented code block in standard markdown, but our parser
    // does not recognise that — it falls into a paragraph. What matters is 4 spaces does
    // not trigger the indented-fence path.
    const node = result[0]
    expect(node?.kind).not.toBe('code')
  })

  it('indented fence dedents its body by the opening indent', () => {
    const result = parseMarkdown('  ```\n  hello\n  ```')
    expect(result).toHaveLength(1)
    const node = result[0]
    expect(node?.kind).toBe('code')
    if (node?.kind !== 'code') return
    expect(node.code).toBe('hello')
  })
})

describe('parseMarkdown — single-newline breaks', () => {
  it('lines within a paragraph join with a space when breaks is false', () => {
    const result = parseMarkdown('line one\nline two', { breaks: false })
    expect(result).toHaveLength(1)
    const node = result[0]
    expect(node?.kind).toBe('paragraph')
    if (node?.kind !== 'paragraph') return
    expect(node.inline).toEqual([text('line one line two')])
  })

  it('lines within a paragraph produce break nodes when breaks is true', () => {
    const result = parseMarkdown('line one\nline two', { breaks: true })
    expect(result).toHaveLength(1)
    const node = result[0]
    expect(node?.kind).toBe('paragraph')
    if (node?.kind !== 'paragraph') return
    expect(node.inline).toEqual([text('line one'), br(), text('line two')])
  })

  it('blank line still separates paragraphs when breaks is true', () => {
    const result = parseMarkdown('para one\n\npara two', { breaks: true })
    expect(result).toHaveLength(2)
    expect(result[0]?.kind).toBe('paragraph')
    expect(result[1]?.kind).toBe('paragraph')
  })
})

describe('parseMarkdown — HTML pre-processing', () => {
  it('strips HTML comments before parsing', () => {
    const result = parseMarkdown('before\n<!-- comment -->\nafter')
    // The comment becomes an empty line or is collapsed; "before" and "after" become paragraphs.
    const texts = result.flatMap((n) => (n.kind === 'paragraph' ? n.inline : [])).filter((n): n is Extract<InlineNode, { kind: 'text' }> => n.kind === 'text').map((n) => n.value)
    expect(texts).toContain('before')
    expect(texts).toContain('after')
    // The comment text itself must not appear.
    expect(texts.join('')).not.toContain('comment')
  })

  it('details/summary tags are stripped; inner text is kept', () => {
    const result = parseMarkdown('<details>\n<summary>Title</summary>\nbody\n</details>')
    const texts = result.flatMap((n) => (n.kind === 'paragraph' ? n.inline : [])).filter((n): n is Extract<InlineNode, { kind: 'text' }> => n.kind === 'text').map((n) => n.value)
    expect(texts.join(' ')).toContain('Title')
    expect(texts.join(' ')).toContain('body')
  })
})

describe('parseMarkdown — paragraph', () => {
  it('parses a plain paragraph', () => {
    expect(parseMarkdown('hello world')).toEqual([paragraph([text('hello world')])])
  })
})
