// One file's hunks, styled by the diff-added/diff-removed tokens, never a raw colour.
import { cn } from '@/renderer/lib/utils'
import type { DiffHunk, FileDiff } from '@/utils/sessions/transcript'
import { diffSummary, hunkHeader } from '@/renderer/components/conversation-model'

function HunkView({ hunk, header }: { readonly hunk: DiffHunk; readonly header: boolean }) {
  return (
    <div className="flex flex-col">
      {header ? <div className="px-3 py-1 font-mono text-meta wrap-anywhere text-muted-foreground">{hunkHeader(hunk)}</div> : null}
      <pre className={cn('overflow-x-auto px-3 font-mono text-meta leading-[1.5]', header ? 'pb-2' : 'py-1')}>
        {hunk.lines.map((line, index) => (
          <div
            key={index}
            className={cn(
              'whitespace-pre-wrap',
              line.sign === 'add' && 'bg-diff-added text-diff-added-foreground',
              line.sign === 'del' && 'bg-diff-removed text-diff-removed-foreground',
            )}
          >
            {line.text}
          </div>
        ))}
      </pre>
    </div>
  )
}

/** `header={false}` omits the summary bar for a caller that already names the file; `hunkHeaders={false}` omits each `@@` line. */
export function DiffView({ diff, header = true, hunkHeaders = true }: { readonly diff: FileDiff; readonly header?: boolean; readonly hunkHeaders?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border">
      {header ? <div className="border-b border-border bg-muted px-3 py-1.5 font-mono text-meta wrap-anywhere text-foreground-secondary">{diffSummary(diff)}</div> : null}
      {diff.hunks.map((hunk, index) => (
        <HunkView key={index} hunk={hunk} header={hunkHeaders} />
      ))}
    </div>
  )
}
