// The Board's own banners, above the list or kanban, in a fixed order: store
// error, Not reading, repository banners. The repository banners are the viewed repo's only.
import { ErrorBanner } from '@/renderer/components/error-banner'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { BoardProjection, BoardSnapshot } from '@/types/board'
import type { RepoId } from '@/utils/repos'
import { BOARD_TRY_AGAIN_LABEL, githubUnavailableBanner, notReadyCopy } from '@/renderer/pages/board/copy'
import { linearSetupBannerFor, ownershipBannerFor } from '@/renderer/pages/board/owner'
import { storeBannerCopy } from '@/renderer/pages/board/tick'
import type { RepositoryState } from '@/types/state'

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

function GithubUnavailableBanner({ state }: { readonly state: Extract<RepositoryState, { readonly ok: false; readonly reason: 'github-unavailable' }> }) {
  const refresh = useActionMutation('board.refresh')
  const banner = githubUnavailableBanner(state.kind, state.message)
  return (
    <ErrorBanner
      tone="danger"
      message={`${state.repo} — ${banner.message}`}
      action={banner.retry ? { label: BOARD_TRY_AGAIN_LABEL, onClick: () => void refresh.perform({ source: 'github' }) } : undefined}
    />
  )
}

function NotReadingBanner({ projection, repo }: { readonly projection: BoardProjection; readonly repo: RepoId | null }) {
  const scoped = projection.notReady.filter((state) => state.repoId === repo)
  if (scoped.length === 0) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {scoped.map((state) => {
        if (state.reason === 'github-unavailable') {
          return <GithubUnavailableBanner key={state.repoId} state={state} />
        }
        return <ErrorBanner key={state.repoId} message={`${state.displayName} — ${notReadyCopy(state)}`} />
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
