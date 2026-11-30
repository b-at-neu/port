// The Board's own banners, below Waiting on you, in a fixed order: store
// error, Not reading, repository banners, Ungated PRs.
import { ErrorBanner } from '@/renderer/components/error-banner'
import { TicketRow } from '@/renderer/components/ticket-row'
import type { BoardItemRow, BoardProjection, BoardSnapshot } from '@/types/board'
import { UNGATED_BANNER_NOTE, notReadyCopy, ungatedBannerHeading } from '@/renderer/pages/board/copy'
import { linearSetupBannerFor, ownershipBannerFor } from '@/renderer/pages/board/owner'
import { storeBannerCopy } from '@/renderer/pages/board/tick'
import { useListSelection } from '@/renderer/app/list-selection'

interface BoardBannersProps {
  readonly snapshot: BoardSnapshot
  readonly projection: BoardProjection
  // Already scoped to the selected repo, same as the main sections — see
  // `screen.tsx`.
  readonly ungated: readonly BoardItemRow[]
  readonly selection: ReturnType<typeof useListSelection>
}

function StoreBanner({ snapshot }: { readonly snapshot: BoardSnapshot }) {
  const message = storeBannerCopy(snapshot.runStates.store)
  if (message === null) return null
  return (
    <div className="px-4 pt-3">
      <ErrorBanner message={message} />
    </div>
  )
}

function NotReadingBanner({ projection }: { readonly projection: BoardProjection }) {
  if (projection.notReady.length === 0) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {projection.notReady.map((state) => {
        const name = 'repo' in state && state.repo !== undefined ? state.repo : state.displayName
        return <ErrorBanner key={state.repoId} message={`${name} — ${notReadyCopy(state)}`} />
      })}
    </div>
  )
}

function RepoBanners({ snapshot }: { readonly snapshot: BoardSnapshot }) {
  const banners = snapshot.dispatch.flatMap((status) => {
    const repoName = snapshot.tick.find((report) => report.repoId === status.repoId)?.displayName ?? status.repoId
    return [ownershipBannerFor(status, repoName), linearSetupBannerFor(status, repoName)].flatMap((message) => (message !== null ? [{ repoId: status.repoId, message }] : []))
  })
  if (banners.length === 0) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {banners.map(({ repoId, message }) => (
        <ErrorBanner key={`${repoId}:${message}`} message={message} />
      ))}
    </div>
  )
}

// Excluded from the main sections (`screen.tsx`), so this is each row's one
// mount — same `selection` and bare `data-row-key` a section row would use.
function UngatedBanner({ rows, selection }: { readonly rows: readonly BoardItemRow[]; readonly selection: ReturnType<typeof useListSelection> }) {
  if (rows.length === 0) return null
  return (
    <div className="flex flex-col gap-1 px-4 pt-3">
      <div className="text-small font-medium text-foreground">{ungatedBannerHeading(rows.length)}</div>
      <p className="text-meta text-muted-foreground">{UNGATED_BANNER_NOTE}</p>
      <div>
        {rows.map((row) => (
          <TicketRow key={`${row.item.repoId}:${String(row.ticket.ref.number)}`} row={row} rowProps={selection.rowProps(`${row.item.repoId}:${String(row.ticket.ref.number)}`)} />
        ))}
      </div>
    </div>
  )
}

export function BoardBanners({ snapshot, projection, ungated, selection }: BoardBannersProps) {
  return (
    <>
      <StoreBanner snapshot={snapshot} />
      <NotReadingBanner projection={projection} />
      <RepoBanners snapshot={snapshot} />
      <UngatedBanner rows={ungated} selection={selection} />
    </>
  )
}
