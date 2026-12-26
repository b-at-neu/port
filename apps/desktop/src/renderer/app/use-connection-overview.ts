// The one hook behind the Connections tab and the footer popover: four queries folded through the pure model.
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { connectionOverview } from '@/renderer/app/connections-model'
import { useOlderModels } from '@/renderer/app/use-older-models'
import type { BoardSnapshot } from '@/types/board'
import type { ConnectionLine } from '@/types/settings'

interface ConnectionOverviewView {
  readonly lines: readonly ConnectionLine[]
  readonly snapshot: BoardSnapshot | undefined
  readonly preflight: ReturnType<typeof useIpcQuery<'runtime.preflight'>>
  readonly gh: ReturnType<typeof useIpcQuery<'gh.status'>>
  readonly tokenService: ReturnType<typeof useIpcQuery<'auth.tokenService'>>
  readonly board: ReturnType<typeof useIpcQuery<'board.snapshot'>>
  readonly repos: ReturnType<typeof useIpcQuery<'repos.list'>>
}

export function useConnectionOverview(): ConnectionOverviewView {
  const preflight = useIpcQuery('runtime.preflight')
  const gh = useIpcQuery('gh.status')
  const tokenService = useIpcQuery('auth.tokenService')
  const board = useIpcQuery('board.snapshot')
  const repos = useIpcQuery('repos.list')
  const displayNames: Record<string, string> = {}
  if (repos.data?.ok === true) {
    for (const entry of repos.data.repositories) displayNames[entry.id] = 'config' in entry ? entry.config.repo : entry.displayName
  }
  const now = useNow()
  const olderModels = useOlderModels()
  const lines = connectionOverview({ preflight, olderModels, gh, tokenService, snapshot: board.data, displayNames, now })
  return { lines, snapshot: board.data, preflight, gh, tokenService, board, repos }
}
