// The Set up port state both the setup screen and Settings → Connections read: five queries, the sign-in probe and the add-repository action, folded through `setupModel`.
import { useState } from 'react'
import { useAction } from '@/renderer/data/use-action'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { setupModel } from '@/renderer/lib/setup-model'
import { isReadyRepo } from '@/utils/repos'
import type { IdentityStatus } from '@/types/identity'
import type { RuntimeProbe } from '@/types/runtime'

/** Polls every 2 s while authorizing (waiting for device-code entry), 30 s otherwise. */
const IDENTITY_REFETCH_INTERVAL = (data: IdentityStatus | undefined): number => (data?.kind === 'authorizing' ? 2_000 : 30_000)

export function useSetup() {
  const preflight = useIpcQuery('runtime.preflight')
  const gh = useIpcQuery('gh.status')
  const identity = useIpcQuery('auth.status', undefined, { refetchInterval: IDENTITY_REFETCH_INTERVAL })
  const stack = useIpcQuery('gh.stackExtension')
  const repos = useIpcQuery('repos.list')
  const probeAction = useAction('runtime.probe')
  const addRepo = useActionMutation('repos.add', { invalidates: ['repos.list'] })
  const [probe, setProbe] = useState<RuntimeProbe | null>(null)
  const [probeError, setProbeError] = useState(false)
  const [repoError, setRepoError] = useState<string | null>(null)

  const model = setupModel(preflight, probe, gh, identity.data ?? null, stack, repos)
  const firstReady = repos.data?.ok === true ? repos.data.repositories.find(isReadyRepo) : undefined

  async function testSignIn(): Promise<void> {
    setProbeError(false)
    try {
      setProbe(await probeAction.run({ repoId: firstReady !== undefined ? firstReady.id : null }))
    } catch {
      setProbeError(true)
    }
  }

  async function addRepository(): Promise<void> {
    setRepoError(null)
    const result = await addRepo.perform(undefined)
    if (result !== 'unreachable' && !result.ok) setRepoError(result.message)
  }

  return {
    model,
    probe,
    firstReady,
    anyErrored: preflight.status === 'error' || gh.status === 'error' || stack.status === 'error' || repos.status === 'error',
    loading: { claude: preflight.status === 'pending', gh: gh.status === 'pending', stack: stack.status === 'pending', repo: repos.status === 'pending' },
    pending: { probe: probeAction.pending, gh: gh.isFetching, stack: stack.isFetching, add: addRepo.pending },
    probeError,
    repoError,
    testSignIn,
    addRepository,
    recheckGh: () => void gh.refetch(),
    recheckStack: () => void stack.refetch(),
  }
}
