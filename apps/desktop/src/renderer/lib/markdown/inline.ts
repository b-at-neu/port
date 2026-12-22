// Inline parse and the link-scheme allowlist — pure, no DOM, no `node:` import. Unrecognized text is literal, with literal runs always coalesced.
import type { InlineNode } from '@/types/markdown'

/** Every other scheme renders as literal text, since a `javascript:` href in an Electron renderer is a code-execution sink. */
const LINK_SCHEMES = ['http://', 'https://']

function isAllowedHref(href: string): boolean {
  return LINK_SCHEMES.some((scheme) => href.startsWith(scheme))
}

interface Match {
  readonly node: InlineNode
  readonly length: number
}

export interface InlineOptions {
  readonly breaks: boolean
}

/** Code span: delimiter can be a run of one or more backticks, closed only by a run of the same length. */
function matchCodeSpan(src: string, at: number): Match | null {
  if (src[at] !== '`') return null
  let run = 0
  while (src[at + run] === '`') run++
  const opening = src.slice(at, at + run)
  const closeIdx = src.indexOf(opening, at + run)
  if (closeIdx === -1) return null
  const inner = src.slice(at + run, closeIdx)
  return { node: { kind: 'code', value: inner.trim() }, length: closeIdx + run - at }
}

/** `<br>`, `<br/>` or `<br />` (case-insensitive) → break node, always, regardless of the `breaks` option. */
function matchBr(src: string, at: number): Match | null {
  if (src[at] !== '<') return null
  const slice = src.slice(at, at + 7)
  const m = /^<br\s*\/?>$/i.exec(slice.slice(0, 7)) ?? /^<br\s*\/?>(?=\s)/i.exec(slice)
  // Try lengths 4, 5, 6 for <br>, <br/>, <br />.
  for (const len of [4, 5, 6]) {
    const candidate = src.slice(at, at + len)
    if (/^<br\s*\/?>$/i.test(candidate)) {
      return { node: { kind: 'break' }, length: len }
    }
  }
  return m !== null ? { node: { kind: 'break' }, length: m[0].length } : null
}

/** Backslash escape: `\` followed by an ASCII punctuation character → that character as a literal. */
const ASCII_PUNCT = /^\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/

function matchBackslashEscape(src: string, at: number): Match | null {
  if (src[at] !== '\\') return null
  const m = ASCII_PUNCT.exec(src.slice(at))
  if (!m) return null
  return { node: { kind: 'text', value: m[1] ?? '' }, length: m[0].length }
}

function matchStrikethrough(src: string, at: number, options: InlineOptions): Match | null {
  if (!src.startsWith('~~', at)) return null
  const closeIdx = src.indexOf('~~', at + 2)
  if (closeIdx === -1 || closeIdx === at + 2) return null
  const inner = src.slice(at + 2, closeIdx)
  return { node: { kind: 'strikethrough', children: parseInline(inner, options) }, length: closeIdx + 2 - at }
}

function matchStrong(src: string, at: number, options: InlineOptions): Match | null {
  if (!src.startsWith('**', at)) return null
  const closeIdx = src.indexOf('**', at + 2)
  if (closeIdx === -1 || closeIdx === at + 2) return null
  const inner = src.slice(at + 2, closeIdx)
  return { node: { kind: 'strong', children: parseInline(inner, options) }, length: closeIdx + 2 - at }
}

function matchUnderscoreStrong(src: string, at: number, options: InlineOptions): Match | null {
  if (!src.startsWith('__', at)) return null
  // Opening `__` must not have an alphanumeric on the inward side.
  const afterOpen = src[at + 2]
  if (afterOpen !== undefined && /\w/.test(afterOpen)) return null
  // Outward-facing char (before `__`) must not be alphanumeric.
  const before = at > 0 ? src[at - 1] : undefined
  if (before !== undefined && /\w/.test(before)) return null
  const closeIdx = src.indexOf('__', at + 2)
  if (closeIdx === -1 || closeIdx === at + 2) return null
  // Closing `__` must not have an alphanumeric on the inward side.
  const beforeClose = src[closeIdx - 1]
  if (beforeClose !== undefined && /\w/.test(beforeClose)) return null
  const inner = src.slice(at + 2, closeIdx)
  return { node: { kind: 'strong', children: parseInline(inner, options) }, length: closeIdx + 2 - at }
}

/** Declines whenever `matchStrong` would also match, so an unclosed `**` falls through to a literal `*` rather than a misparsed span. */
function matchEmphasis(src: string, at: number, options: InlineOptions): Match | null {
  if (src[at] !== '*' || src[at + 1] === '*') return null
  const closeIdx = src.indexOf('*', at + 1)
  if (closeIdx === -1 || closeIdx === at + 1) return null
  const inner = src.slice(at + 1, closeIdx)
  return { node: { kind: 'emphasis', children: parseInline(inner, options) }, length: closeIdx + 1 - at }
}

/** `_` / `__` open or close only at a word boundary (the outward-facing char is not alphanumeric). */
function matchUnderscoreEmphasis(src: string, at: number, options: InlineOptions): Match | null {
  if (src[at] !== '_' || src[at + 1] === '_') return null
  const before = at > 0 ? src[at - 1] : undefined
  if (before !== undefined && /\w/.test(before)) return null
  const afterOpen = src[at + 1]
  if (afterOpen !== undefined && /\w/.test(afterOpen)) return null
  const closeIdx = src.indexOf('_', at + 1)
  if (closeIdx === -1 || closeIdx === at + 1) return null
  const beforeClose = src[closeIdx - 1]
  if (beforeClose !== undefined && /\w/.test(beforeClose)) return null
  const inner = src.slice(at + 1, closeIdx)
  return { node: { kind: 'emphasis', children: parseInline(inner, options) }, length: closeIdx + 1 - at }
}

/** The `)` that closes `(href)`, tracking nested-paren depth so an href with its own balanced parens is not truncated at the first `)`. */
function findLinkClose(src: string, start: number): number {
  let depth = 0
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (ch === '(') depth++
    else if (ch === ')') {
      if (depth === 0) return i
      depth--
    }
  }
  return -1
}

/** An unrecognized href scheme still consumes the whole span but emits it back as literal text. Declines when preceded by `!` — image syntax is out of scope. */
function matchLink(src: string, at: number): Match | null {
  if (src[at] !== '[') return null
  if (src[at - 1] === '!') return null
  const textEnd = src.indexOf(']', at + 1)
  if (textEnd === -1 || src[textEnd + 1] !== '(') return null
  const hrefEnd = findLinkClose(src, textEnd + 2)
  if (hrefEnd === -1) return null
  const text = src.slice(at + 1, textEnd)
  const href = src.slice(textEnd + 2, hrefEnd)
  const length = hrefEnd + 1 - at
  if (!isAllowedHref(href)) {
    return { node: { kind: 'text', value: src.slice(at, hrefEnd + 1) }, length }
  }
  return { node: { kind: 'link', text, href }, length }
}

/** Trailing punctuation that is trimmed from bare autolinks. Unbalanced trailing `)` is handled separately. */
const TRAILING_PUNCT = /[.,!?;:]+$/

function trimAutolinkHref(href: string): string {
  // Strip trailing punctuation.
  let result = href.replace(TRAILING_PUNCT, '')
  // Strip a trailing `)` only when there is no matching `(` in the href.
  while (result.endsWith(')') && !result.includes('(')) {
    result = result.slice(0, -1)
  }
  return result
}

/** `http(s)://…` bare autolink — started at a non-alphanumeric boundary (or the start of string). */
function matchBareAutolink(src: string, at: number): Match | null {
  if (at > 0) {
    const prev = src[at - 1]
    // Must follow a non-alphanumeric boundary.
    if (prev !== undefined && /\w/.test(prev)) return null
  }
  const slice = src.slice(at)
  if (!slice.startsWith('http://') && !slice.startsWith('https://')) return null
  // Consume until whitespace or string end.
  let end = at
  while (end < src.length && !/\s/.test(src[end] ?? '')) end++
  const raw = src.slice(at, end)
  const href = trimAutolinkHref(raw)
  if (!isAllowedHref(href)) return null
  return { node: { kind: 'link', text: href, href }, length: href.length }
}

/** `<http(s)://…>` angle-bracket autolink. Any other scheme stays literal. */
function matchAngleAutolink(src: string, at: number): Match | null {
  if (src[at] !== '<') return null
  const closeIdx = src.indexOf('>', at + 1)
  if (closeIdx === -1) return null
  const inner = src.slice(at + 1, closeIdx)
  if (!isAllowedHref(inner)) return null
  return { node: { kind: 'link', text: inner, href: inner }, length: closeIdx + 1 - at }
}

export function parseInline(src: string, options: InlineOptions = { breaks: false }): readonly InlineNode[] {
  const nodes: InlineNode[] = []
  let literal = ''
  let i = 0

  function flushLiteral(): void {
    if (literal !== '') {
      nodes.push({ kind: 'text', value: literal })
      literal = ''
    }
  }

  while (i < src.length) {
    // Newline handling when breaks option is on.
    if (options.breaks && src[i] === '\n') {
      flushLiteral()
      nodes.push({ kind: 'break' })
      i++
      continue
    }

    const match =
      matchBackslashEscape(src, i) ??
      matchBr(src, i) ??
      matchCodeSpan(src, i) ??
      matchStrikethrough(src, i, options) ??
      matchStrong(src, i, options) ??
      matchUnderscoreStrong(src, i, options) ??
      matchEmphasis(src, i, options) ??
      matchUnderscoreEmphasis(src, i, options) ??
      matchLink(src, i) ??
      matchAngleAutolink(src, i) ??
      matchBareAutolink(src, i)

    if (match !== null) {
      flushLiteral()
      nodes.push(match.node)
      i += match.length
      continue
    }
    literal += src[i] ?? ''
    i++
  }
  flushLiteral()
  return nodes
}
