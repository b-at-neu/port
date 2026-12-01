// The Board's own banners, above the list or kanban, in a fixed order: store
// error, Not reading, repository banners.
import { ErrorBanner } from '@/renderer/components/error-banner'
import type { BoardProjection, BoardSnapshot } from '@/types/board'
import { notReadyCopy } from '@/renderer/pages/board/copy'
import { linearSetupBannerFor, ownershipBannerFor } from '@/renderer/pages/board/owner'
import { storeBannerCopy } from '@/renderer/pages/board/tick'

interface BoardBannersProps {
  readonly snapshot: BoardSnapshot
  readonly projection: BoardProjection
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

export function BoardBanners({ snapshot, projection }: BoardBannersProps) {
  return (
    <>
      <StoreBanner snapshot={snapshot} />
      <NotReadingBanner projection={projection} />
      <RepoBanners snapshot={snapshot} />
    </>
  )
}
