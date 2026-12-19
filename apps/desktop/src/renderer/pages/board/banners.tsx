// The Board's own banners, above the list or kanban, in a fixed order: store
// error, Not reading, repository banners. The repository banners are the viewed repo's only.
import { ErrorBanner } from '@/renderer/components/error-banner'
import type { BoardProjection, BoardSnapshot } from '@/types/board'
import type { RepoId } from '@/utils/repos'
import { notReadyCopy } from '@/renderer/pages/board/copy'
import { linearSetupBannerFor, ownershipBannerFor } from '@/renderer/pages/board/owner'
import { storeBannerCopy } from '@/renderer/pages/board/tick'

interface BoardBannersProps {
  readonly snapshot: BoardSnapshot
  readonly projection: BoardProjection
  readonly repo: RepoId | null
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

function NotReadingBanner({ projection, repo }: { readonly projection: BoardProjection; readonly repo: RepoId | null }) {
  const scoped = projection.notReady.filter((state) => state.repoId === repo)
  if (scoped.length === 0) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {scoped.map((state) => {
        const name = 'repo' in state && state.repo !== undefined ? state.repo : state.displayName
        return <ErrorBanner key={state.repoId} message={`${name} — ${notReadyCopy(state)}`} />
      })}
    </div>
  )
}

function RepoBanners({ snapshot, repo }: { readonly snapshot: BoardSnapshot; readonly repo: RepoId | null }) {
  const banners = snapshot.dispatch.filter((status) => status.repoId === repo).flatMap((status) => {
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

export function BoardBanners({ snapshot, projection, repo }: BoardBannersProps) {
  return (
    <>
      <StoreBanner snapshot={snapshot} />
      <NotReadingBanner projection={projection} repo={repo} />
      <RepoBanners snapshot={snapshot} repo={repo} />
    </>
  )
}
