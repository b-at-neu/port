import { parentPort, workerData } from 'node:worker_threads'
import type { OffloadRequest } from '@/main/worker/protocol'
import type { PlatformPaths } from '@/types/platform'
import { createPlatform, headlessHost } from '@/main/platform'
import { createGithubBinding } from '@/main/platform/github-binding'
import { createInProcessEngine } from '@/main/worker/engine'
import { handleRequest } from '@/main/worker/dispatch'
import { stagePromptsDir } from '@/main/sessions/hosting/stage-prompt-store'
import type { GitHubRepoRef } from '@/types/github'
import type { TokenProvider } from '@/types/token'

function isWorkerData(value: unknown): value is { readonly paths: PlatformPaths } {
  return typeof value === 'object' && value !== null && typeof (value as { paths?: unknown }).paths === 'object'
}

if (!isWorkerData(workerData)) throw new Error('the state worker was started without its paths')

/** A seedable token store: main pre-resolves the installation token and sends it with each request. */
function createSeedableProvider(): TokenProvider & { seed(repo: GitHubRepoRef, token: string): void } {
  const tokens = new Map<string, string>()
  return {
    get(repo) {
      const key = `${repo.owner}/${repo.name}`
      const token = tokens.get(key)
      if (token !== undefined) return Promise.resolve({ ok: true, token, expiresAt: '' })
      return Promise.resolve({ ok: false, kind: 'signed-out', message: `No token seeded for ${key}.` })
    },
    seed(repo, token) {
      tokens.set(`${repo.owner}/${repo.name}`, token)
    },
  }
}

const provider = createSeedableProvider()
const binding = createGithubBinding(provider, undefined, globalThis.fetch)
const platform = createPlatform(headlessHost(workerData.paths), binding)
const engine = createInProcessEngine({ ...platform, stagePromptsDir: stagePromptsDir(workerData.paths.userData), seedToken: (repo, token) => provider.seed(repo, token) })

parentPort?.on('message', (request: OffloadRequest) => {
  void handleRequest(engine, request).then((response) => parentPort?.postMessage(response))
})
