// Block parse — pure, no DOM, no `node:` import. Recognizes a bounded subset: ATX headings, paragraphs, fenced code, blockquote, lists with one level of nesting and task items, GFM pipe tables, thematic breaks. Anything else falls into an ordinary paragraph's literal text, never dropped or interpreted.
import { parseInline } from '@/renderer/lib/markdown/inline'
import type { InlineOptions } from '@/renderer/lib/markdown/inline'
import { stripGitHubHtml } from '@/renderer/lib/markdown/html'
import type { BlockNode, ListItem, TableAlign, TableRow } from '@/types/markdown'

const ATX_HEADING = /^(#{1,6})\s+(.*)$/
const THEMATIC_BREAK = /^(?:-{3,}|\*{3,}|_{3,})$/
const FENCE_OPEN = /^(\s{0,3})(`{3,}|~{3,})\s*(\S*)\s*$/
const FENCE_LINE = /^(`{3,}|~{3,})\s*(\S*)\s*$/
const BLOCKQUOTE_LINE = /^>\s?(.*)$/
const UNORDERED_ITEM = /^(\s*)[-*+]\s+(.*)$/
const ORDERED_ITEM = /^(\s*)\d+\.\s+(.*)$/
const TASK_ITEM = /^\[([ xX])\]\s+(.*)$/
const TABLE_DELIMITER_ROW = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/

export interface BlockOptions {
  readonly breaks: boolean
}

function isBlank(line: string): boolean {
  return line.trim() === ''
}

function isBlockStart(line: string): boolean {
  return ATX_HEADING.test(line) || THEMATIC_BREAK.test(line.trim()) || FENCE_LINE.test(line) || FENCE_OPEN.test(line) || BLOCKQUOTE_LINE.test(line) || UNORDERED_ITEM.test(line) || ORDERED_ITEM.test(line)
}

function leadingSpaces(line: string): number {
  return line.length - line.trimStart().length
}

function splitTableRow(line: string): readonly string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function inlineOpts(options: BlockOptions): InlineOptions {
  return { breaks: options.breaks }
}

/** A blank line or the start of anything block-shaped stops a paragraph. When `breaks` is on, lines join with `\n`; otherwise with a single space. */
function paragraphLines(lines: readonly string[], start: number, options: BlockOptions): { readonly text: string; readonly next: number } {
  const collected: string[] = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined || isBlank(line)) break
    if (isBlockStart(line)) break
    collected.push(line.trim())
    i++
  }
  const sep = options.breaks ? '\n' : ' '
  return { text: collected.join(sep), next: i }
}

function parseFence(lines: readonly string[], start: number): { readonly node: BlockNode; readonly next: number } {
  const openLine = lines[start] ?? ''
  const openMatch = FENCE_OPEN.exec(openLine)
  const indent = openMatch?.[1]?.length ?? 0
  const marker = (openMatch?.[2] ?? openLine).charAt(indent)
  const language = openMatch?.[3]?.trim()
  const code: string[] = []
  let i = start + 1
  const closeRe = new RegExp(`^\\s{0,${indent}}${marker}{3,}\\s*$`)
  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined) break
    if (closeRe.test(line)) {
      i++
      break
    }
    // Dedent by the opening fence's indent.
    code.push(line.slice(Math.min(indent, leadingSpaces(line))))
    i++
  }
  return { node: { kind: 'code', language: language && language !== '' ? language : null, code: code.join('\n') }, next: i }
}

function parseBlockquote(lines: readonly string[], start: number, options: BlockOptions): { readonly node: BlockNode; readonly next: number } {
  const inner: string[] = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined) break
    const match = BLOCKQUOTE_LINE.exec(line)
    if (!match) break
    inner.push(match[1] ?? '')
    i++
  }
  return { node: { kind: 'blockquote', children: parseMarkdown(inner.join('\n'), options) }, next: i }
}

/** Collects one list's worth of top-level items. A more-indented following line becomes that item's `children` — one level of nested list, never a second. */
function parseList(lines: readonly string[], start: number, ordered: boolean, options: BlockOptions): { readonly node: BlockNode; readonly next: number } {
  const items: ListItem[] = []
  const markerRe = ordered ? ORDERED_ITEM : UNORDERED_ITEM
  let i = start

  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined || isBlank(line)) break
    const match = markerRe.exec(line)
    if (!match) break
    const indent = leadingSpaces(line)
    let rest = match[2] ?? ''
    i++

    const nestedRaw: string[] = []
    while (i < lines.length) {
      const next = lines[i]
      if (next === undefined || isBlank(next)) break
      if (leadingSpaces(next) <= indent) break
      nestedRaw.push(next)
      i++
    }

    const taskMatch = TASK_ITEM.exec(rest)
    const checked = taskMatch ? taskMatch[1]?.toLowerCase() === 'x' : null
    if (taskMatch) rest = taskMatch[2] ?? ''

    let children: readonly BlockNode[] = []
    if (nestedRaw.length > 0) {
      const first = nestedRaw[0] ?? ''
      const nestedOrdered = ORDERED_ITEM.test(first)
      const nestedIndent = leadingSpaces(first)
      const dedented = nestedRaw.map((raw) => raw.slice(Math.min(nestedIndent, leadingSpaces(raw))))
      children = [parseList(dedented, 0, nestedOrdered, options).node]
    }

    items.push({ inline: parseInline(rest, inlineOpts(options)), checked, children })
  }

  return { node: { kind: 'list', ordered, items }, next: i }
}

function toAlign(cell: string): TableAlign {
  const trimmed = cell.trim()
  const left = trimmed.startsWith(':')
  const right = trimmed.endsWith(':')
  if (left && right) return 'center'
  if (right) return 'right'
  if (left) return 'left'
  return null
}

/** GFM pipe table: a header row immediately followed by a delimiter row; `null` when the second line isn't one, so the caller falls back to a paragraph. */
function parseTable(lines: readonly string[], start: number, options: BlockOptions): { readonly node: BlockNode; readonly next: number } | null {
  const headerLine = lines[start]
  const delimiterLine = lines[start + 1]
  if (headerLine === undefined || delimiterLine === undefined) return null
  if (!headerLine.includes('|') || !TABLE_DELIMITER_ROW.test(delimiterLine.trim())) return null

  const align = splitTableRow(delimiterLine).map(toAlign)
  const header: TableRow = splitTableRow(headerLine).map((cell) => parseInline(cell, inlineOpts(options)))

  const rows: TableRow[] = []
  let i = start + 2
  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined || isBlank(line) || !line.includes('|')) break
    rows.push(splitTableRow(line).map((cell) => parseInline(cell, inlineOpts(options))))
    i++
  }

  return { node: { kind: 'table', header, align, rows }, next: i }
}

export function parseMarkdown(src: string, options: BlockOptions = { breaks: false }): readonly BlockNode[] {
  const cleaned = stripGitHubHtml(src)
  const lines = cleaned.split(/\r?\n/)
  const blocks: BlockNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (line === undefined || isBlank(line)) {
      i++
      continue
    }

    const heading = ATX_HEADING.exec(line)
    if (heading) {
      const level = (heading[1]?.length ?? 1) as 1 | 2 | 3 | 4 | 5 | 6
      blocks.push({ kind: 'heading', level, inline: parseInline(heading[2] ?? '', inlineOpts(options)) })
      i++
      continue
    }

    if (THEMATIC_BREAK.test(line.trim())) {
      blocks.push({ kind: 'thematic-break' })
      i++
      continue
    }

    if (FENCE_OPEN.test(line)) {
      const fence = parseFence(lines, i)
      blocks.push(fence.node)
      i = fence.next
      continue
    }

    if (BLOCKQUOTE_LINE.test(line)) {
      const quote = parseBlockquote(lines, i, options)
      blocks.push(quote.node)
      i = quote.next
      continue
    }

    if (UNORDERED_ITEM.test(line)) {
      const list = parseList(lines, i, false, options)
      blocks.push(list.node)
      i = list.next
      continue
    }

    if (ORDERED_ITEM.test(line)) {
      const list = parseList(lines, i, true, options)
      blocks.push(list.node)
      i = list.next
      continue
    }

    const table = parseTable(lines, i, options)
    if (table) {
      blocks.push(table.node)
      i = table.next
      continue
    }

    const paragraph = paragraphLines(lines, i, options)
    blocks.push({ kind: 'paragraph', inline: parseInline(paragraph.text, inlineOpts(options)) })
    i = paragraph.next
  }

  return blocks
}
