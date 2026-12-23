// Inline parse and the link-scheme allowlist — pure, no DOM, no `node:` import. Unrecognized text is literal, with literal runs always coalesced.
import type { InlineNode } from '@/types/markdown'

/** Every other scheme renders as literal text, since a `javascript:` href in an Electron renderer is a code-execution sink. */
const LINK_SCHEMES = ['http://', 'https://']

function isAllowedHref(href: string): boolean {
  return LINK_SCHEMES.some((scheme) => href.startsWith(scheme))
}

function isHttps(href: string): boolean {
  return href.startsWith('https://')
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
  // Try lengths 4, 5, 6 for <br>, <br/>, <br />.
  for (const len of [4, 5, 6]) {
    const candidate = src.slice(at, at + len)
    if (/^<br\s*\/?>$/i.test(candidate)) {
      return { node: { kind: 'break' }, length: len }
    }
  }
  const m7 = /^<br\s*\/?>$/i.exec(src.slice(at, at + 7))
  return m7 ? { node: { kind: 'break' }, length: m7[0].length } : null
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
  // Opening `__` must have a non-alphanumeric (or nothing) to its left — the outward-facing side.
  const before = at > 0 ? src[at - 1] : undefined
  if (before !== undefined && /\w/.test(before)) return null
  const closeIdx = src.indexOf('__', at + 2)
  if (closeIdx === -1 || closeIdx === at + 2) return null
  // Closing `__` must have a non-alphanumeric (or nothing) to its right — the outward-facing side.
  const afterClose = src[closeIdx + 2]
  if (afterClose !== undefined && /\w/.test(afterClose)) return null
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
  // Opening `_` must have a non-alphanumeric (or nothing) to its left — the outward-facing side.
  const before = at > 0 ? src[at - 1] : undefined
  if (before !== undefined && /\w/.test(before)) return null
  const closeIdx = src.indexOf('_', at + 1)
  if (closeIdx === -1 || closeIdx === at + 1) return null
  // Closing `_` must have a non-alphanumeric (or nothing) to its right — the outward-facing side.
  const afterClose = src[closeIdx + 1]
  if (afterClose !== undefined && /\w/.test(afterClose)) return null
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

/** `![alt](https://…)` — emits an image node when src is `https`, else literal text. */
function matchImage(src: string, at: number): Match | null {
  if (src[at] !== '!' || src[at + 1] !== '[') return null
  const altEnd = src.indexOf(']', at + 2)
  if (altEnd === -1 || src[altEnd + 1] !== '(') return null
  const srcEnd = findLinkClose(src, altEnd + 2)
  if (srcEnd === -1) return null
  const alt = src.slice(at + 2, altEnd)
  const url = src.slice(altEnd + 2, srcEnd)
  const length = srcEnd + 1 - at
  if (!isHttps(url)) return { node: { kind: 'text', value: src.slice(at, srcEnd + 1) }, length }
  return { node: { kind: 'image', alt, src: url, href: null }, length }
}

/** `[![alt](img)](href)` — a linked image. Emits an image node with `href` when both `img` and `href` are https; image node with `href: null` when only `img` is https; else literal. */
function matchLinkedImage(src: string, at: number): Match | null {
  if (src[at] !== '[' || src[at + 1] !== '!') return null
  // Parse the inner `![alt](img)`.
  const imgMatch = matchImage(src, at + 1)
  if (imgMatch === null) return null
  // After the inner image, expect `](href)`.
  const afterImg = at + 1 + imgMatch.length
  if (src[afterImg] !== ']' || src[afterImg + 1] !== '(') return null
  const hrefEnd = findLinkClose(src, afterImg + 2)
  if (hrefEnd === -1) return null
  const href = src.slice(afterImg + 2, hrefEnd)
  const length = hrefEnd + 1 - at
  const literal = src.slice(at, hrefEnd + 1)
  if (imgMatch.node.kind !== 'image') return { node: { kind: 'text', value: literal }, length }
  if (!isHttps(href)) return { node: { kind: 'image', alt: imgMatch.node.alt, src: imgMatch.node.src, href: null }, length }
  return { node: { kind: 'image', alt: imgMatch.node.alt, src: imgMatch.node.src, href }, length }
}

/** Bounded regex for `<img …>` — parses `src` and `alt` attributes in any order. */
const IMG_TAG = /^<img\s[^>]{0,1024}>/i
const SRC_ATTR = /\bsrc=(?:"([^"]{0,2048})"|'([^']{0,2048})')/i
const ALT_ATTR = /\balt=(?:"([^"]{0,512})"|'([^']{0,512})')/i

/** `<img src="https://…" alt="…">` — emits an image node when src is `https`, else renders the alt text (or nothing) as a literal. */
function matchImgTag(src: string, at: number): Match | null {
  if (src[at] !== '<') return null
  const slice = src.slice(at, at + 1030)
  const tagMatch = IMG_TAG.exec(slice)
  if (!tagMatch) return null
  const tag = tagMatch[0]
  const srcMatch = SRC_ATTR.exec(tag)
  if (!srcMatch) return null
  const imgSrc = srcMatch[1] ?? srcMatch[2] ?? ''
  const altMatch = ALT_ATTR.exec(tag)
  const alt = altMatch ? (altMatch[1] ?? altMatch[2] ?? '') : ''
  if (!isHttps(imgSrc)) return { node: { kind: 'text', value: alt }, length: tag.length }
  return { node: { kind: 'image', alt, src: imgSrc, href: null }, length: tag.length }
}

/** An unrecognized href scheme still consumes the whole span but emits it back as literal text. Declines when preceded by `!` — image syntax is claimed by matchImage. */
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
      matchImgTag(src, i) ??
      matchCodeSpan(src, i) ??
      matchStrikethrough(src, i, options) ??
      matchStrong(src, i, options) ??
      matchUnderscoreStrong(src, i, options) ??
      matchEmphasis(src, i, options) ??
      matchUnderscoreEmphasis(src, i, options) ??
      matchLinkedImage(src, i) ??
      matchImage(src, i) ??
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
