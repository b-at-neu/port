// DESIGN §4 SessionPane · Files — the session's diff against its base, one collapsible row per file. Polls session.changes every 5s, without useEffect.
import { ChevronRight, FileDiff as FileDiffIcon, RefreshCw } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { DiffView } from '@/renderer/components/diff-view'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { IconButton } from '@/renderer/components/icon-button'
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { formatAgoSeconds } from '@/renderer/lib/time'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionChanges } from '@/types/workspace'
import { shortSha } from '@/renderer/session/copy'
import { FILE_BINARY_TAG, FILE_NEW_TAG, REFRESH_CHANGES, changesEmpty, changesErrorCopy, changesTooLarge, filesChangedAria, filesCountLine, filesUpdatedLine } from '@/renderer/session/pane/copy'
import { filesViewOf } from '@/renderer/session/pane/files-model'
import type { FileRow } from '@/renderer/session/pane/files-model'

type OkChanges = Extract<SessionChanges, { readonly ok: true }>

export function FilesTab({ snapshot }: { readonly snapshot: HostedSessionSnapshot }) {
  const query = useIpcQuery('session.changes', { sessionKey: snapshot.sessionKey }, { refetchInterval: 5000 })
  const data = query.data
  const baseSha = snapshot.workspace.base?.sha ?? null

  return (
    <div data-slot="files-tab" className="flex min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto wrap-anywhere">
      {query.isError ? (
        <ErrorBanner message={changesErrorCopy('unreachable', baseSha)} />
      ) : data === undefined ? (
        <div className="flex flex-col gap-1">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      ) : data.ok === false ? (
        <ErrorBanner message={changesErrorCopy(data, baseSha)} />
      ) : (
        <FilesBody changes={data} baseSha={baseSha} onRefresh={() => void query.refetch()} />
      )}
    </div>
  )
}

function FilesBody({ changes, baseSha, onRefresh }: { readonly changes: OkChanges; readonly baseSha: string | null; readonly onRefresh: () => void }) {
  const now = useNow()
  const view = filesViewOf(changes)
  const sha = changes.base?.sha ?? baseSha ?? ''

  if (view.count === 0) return <EmptyState icon={FileDiffIcon} message={changesEmpty(sha)} />

  return (
    <>
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline gap-x-1.5 text-small text-foreground">
          <span>{filesCountLine(view.count)}</span>
          <span className="tabular-nums text-diff-added-foreground">+{view.additions}</span>
          <span className="tabular-nums text-diff-removed-foreground">−{view.deletions}</span>
          <span className="text-muted-foreground">since</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="font-mono text-meta text-foreground-secondary">{shortSha(sha)}</span>
            </TooltipTrigger>
            <TooltipContent>{sha}</TooltipContent>
          </Tooltip>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
          <span>{filesUpdatedLine(formatAgoSeconds(now.getTime() - new Date(changes.readAt).getTime()))}</span>
          <IconButton label={REFRESH_CHANGES} onClick={onRefresh}>
            <RefreshCw aria-hidden="true" className="size-3.5" />
          </IconButton>
        </div>
      </div>
      {view.truncated ? <ErrorBanner message={changesTooLarge(view.count)} /> : null}
      <div className="flex flex-col">
        {view.rows.map((row) => (
          <FileRowView key={`${row.kind}:${row.path}`} row={row} />
        ))}
      </div>
    </>
  )
}

function Counts({ row }: { readonly row: FileRow }) {
  if (row.kind === 'untracked' || row.kind === 'binary') {
    return <span className="shrink-0 text-meta text-muted-foreground">{row.kind === 'untracked' ? FILE_NEW_TAG : FILE_BINARY_TAG}</span>
  }
  return (
    <span aria-label={filesChangedAria(row.additions, row.deletions)} className="flex shrink-0 gap-1.5 font-mono text-meta tabular-nums">
      <span aria-hidden="true" className="text-diff-added-foreground">
        +{row.additions}
      </span>
      <span aria-hidden="true" className="text-diff-removed-foreground">
        −{row.deletions}
      </span>
    </span>
  )
}

function PathLabel({ path }: { readonly path: string }) {
  return (
    <span title={path} className="min-w-0 flex-1 truncate text-left font-mono text-meta" style={{ direction: 'rtl' }}>
      <bdi>{path}</bdi>
    </span>
  )
}

function FileRowView({ row }: { readonly row: FileRow }) {
  if (row.kind !== 'diff' || row.diff === null) {
    return (
      <div data-slot="file-row" className="flex h-7 items-center gap-2 px-1 pl-6">
        <PathLabel path={row.path} />
        <Counts row={row} />
      </div>
    )
  }
  return (
    <Collapsible data-slot="file-row">
      <CollapsibleTrigger className="flex h-7 w-full items-center gap-1.5 rounded-md px-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-90" />
        <PathLabel path={row.path} />
        <Counts row={row} />
      </CollapsibleTrigger>
      <CollapsibleContent className="py-1 pl-5">
        <DiffView diff={row.diff} header={false} />
      </CollapsibleContent>
    </Collapsible>
  )
}
