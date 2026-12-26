// `BlockNode[]` to React elements — every node becomes its own element or
// literal text child, never raw HTML injection.
import type { ReactNode } from 'react'
import { parseMarkdown } from '@/renderer/lib/markdown/block'
import { parseInline } from '@/renderer/lib/markdown/inline'
import type { BlockNode, InlineNode, ListItem, TableAlign } from '@/types/markdown'
import { cn } from '@/renderer/lib/utils'
import { CodeBlock } from '@/renderer/components/code-block'
import { MarkdownImage } from '@/renderer/components/markdown-image'

// `links: false` renders a link as plain text, for use inside an element that is itself clickable.
function renderInline(nodes: readonly InlineNode[], links = true): ReactNode {
  return nodes.map((node, index): ReactNode => {
    switch (node.kind) {
      case 'text':
        return <span key={index}>{node.value}</span>
      case 'code':
        return (
          <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em] wrap-anywhere text-foreground">
            {node.value}
          </code>
        )
      case 'strong':
        return <strong key={index}>{renderInline(node.children, links)}</strong>
      case 'emphasis':
        return <em key={index}>{renderInline(node.children, links)}</em>
      case 'strikethrough':
        return <del key={index}>{renderInline(node.children, links)}</del>
      case 'break':
        // In inline mode (links === false) render as a space to avoid wrapping inside truncated titles.
        return links ? <br key={index} /> : <span key={index}> </span>
      case 'link':
        if (!links) return <span key={index}>{node.text}</span>
        return (
          <a key={index} href={node.href} target="_blank" rel="noreferrer" className="text-primary-text underline-offset-2 hover:underline">
            {node.text}
          </a>
        )
      case 'image':
        if (!links) return <span key={index}>{node.alt}</span>
        return <MarkdownImage key={index} alt={node.alt} src={node.src} href={node.href} block={false} />
    }
  })
}

/** Returns the sole image node when the inline run contains exactly one image (ignoring surrounding whitespace-only text nodes), or undefined. */
function findSoleImage(inline: readonly InlineNode[]): Extract<InlineNode, { readonly kind: 'image' }> | undefined {
  const meaningful = inline.filter((n) => !(n.kind === 'text' && n.value.trim() === ''))
  if (meaningful.length !== 1) return undefined
  const node = meaningful[0]
  return node?.kind === 'image' ? node : undefined
}

function alignStyle(align: TableAlign | undefined): { readonly textAlign: 'left' | 'center' | 'right' } | undefined {
  return align != null ? { textAlign: align } : undefined
}

function ListItemNode({ item }: { readonly item: ListItem }) {
  if (item.checked === null) {
    return (
      <li className="ml-0">
        <span>{renderInline(item.inline)}</span>
        {item.children.length > 0 ? <MarkdownBlocks nodes={item.children} /> : null}
      </li>
    )
  }
  return (
    <li className="ml-0 list-none">
      <div className="flex items-start gap-1.5">
        <input type="checkbox" checked={item.checked} disabled className="mt-1 size-3.5 shrink-0" />
        <span className="min-w-0">{renderInline(item.inline)}</span>
      </div>
      {item.children.length > 0 ? (
        <div className="pl-5">
          <MarkdownBlocks nodes={item.children} />
        </div>
      ) : null}
    </li>
  )
}

function MarkdownBlocks({ nodes }: { readonly nodes: readonly BlockNode[] }) {
  return (
    <>
      {nodes.map((node, index): ReactNode => {
        switch (node.kind) {
          case 'heading': {
            const Tag = `h${String(node.level)}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
            const size = node.level <= 2 ? 'text-title' : 'text-body'
            return (
              <Tag key={index} className={cn(size, 'font-semibold')}>
                {renderInline(node.inline)}
              </Tag>
            )
          }
          case 'paragraph': {
            const imgNode = findSoleImage(node.inline)
            if (imgNode !== undefined) {
              return <MarkdownImage key={index} alt={imgNode.alt} src={imgNode.src} href={imgNode.href} block />
            }
            return (
              <p key={index} className="text-body leading-[1.6]">
                {renderInline(node.inline)}
              </p>
            )
          }
          case 'code':
            return <CodeBlock key={index} code={node.code} language={node.language} />
          case 'blockquote':
            return (
              <blockquote key={index} className="border-l-2 border-border pl-3 text-muted-foreground">
                <MarkdownBlocks nodes={node.children} />
              </blockquote>
            )
          case 'list': {
            const Tag = node.ordered ? 'ol' : 'ul'
            return (
              <Tag key={index} className={cn('pl-5', node.ordered ? 'list-decimal' : 'list-disc')}>
                {node.items.map((item, itemIndex) => (
                  <ListItemNode key={itemIndex} item={item} />
                ))}
              </Tag>
            )
          }
          case 'table':
            return (
              <table key={index} className="max-w-full border-collapse border border-border text-body">
                <thead>
                  <tr>
                    {node.header.map((cell, cellIndex) => (
                      <th key={cellIndex} style={alignStyle(node.align[cellIndex])} className="border border-border px-2 py-1 text-left font-semibold">
                        {renderInline(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {node.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex} style={alignStyle(node.align[cellIndex])} className="border border-border px-2 py-1">
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          case 'thematic-break':
            return <hr key={index} className="border-border" />
        }
      })}
    </>
  )
}

interface MarkdownProps {
  readonly source: string
  readonly className?: string
  readonly breaks?: boolean
}

// Inline-only markdown from a raw string, with links as plain text — for text inside a clickable element.
export function InlineMarkdown({ source }: { readonly source: string }) {
  return <>{renderInline(parseInline(source), false)}</>
}

// Parses and renders in one call, from a raw markdown string.
export function Markdown({ source, className, breaks = false }: MarkdownProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2 wrap-anywhere', className)}>
      <MarkdownBlocks nodes={parseMarkdown(source, { breaks })} />
    </div>
  )
}
