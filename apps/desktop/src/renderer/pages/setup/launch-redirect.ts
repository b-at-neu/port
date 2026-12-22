// The launch gate — four cheap reads through the query client, reusing
// `setupModel`. A rejected fetch leaves the restored screen in place.
import type { QueryClient } from '@tanstack/react-query'
import { ipcQueryOptions } from '@/renderer/data/query'
import { setupModel } from '@/renderer/lib/setup-model'

export async function shouldRedirectToSetup(queryClient: QueryClient): Promise<boolean> {
  try {
    const [preflight, gh, identity, stack, repos] = await Promise.all([
      queryClient.fetchQuery(ipcQueryOptions('runtime.preflight')),
      queryClient.fetchQuery(ipcQueryOptions('gh.status')),
      queryClient.fetchQuery(ipcQueryOptions('auth.status')),
      queryClient.fetchQuery(ipcQueryOptions('gh.stackExtension')),
      queryClient.fetchQuery(ipcQueryOptions('repos.list')),
    ])
    const model = setupModel({ status: 'success', data: preflight }, null, { status: 'success', data: gh }, identity, { status: 'success', data: stack }, { status: 'success', data: repos })
    return !model.complete
  } catch (error) {
    console.error('[setup] launch redirect check failed', error)
    return false
  }
}
