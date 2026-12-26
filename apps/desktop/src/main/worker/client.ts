import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Platform } from '@/main/platform'
import type { PlatformPaths } from '@/types/platform'
import type { OffloadOp, OffloadParams, OffloadRequest, OffloadResponse, OffloadValue } from '@/main/worker/protocol'
import type { StateEngine } from '@/main/pipeline/context'
import type { RefreshOutcome } from '@/types/state'

interface OffloadWorker {
  postMessage(request: OffloadRequest): void
  terminate(): Promise<unknown>
  on(event: 'message', listener: (response: OffloadResponse) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
}

interface WorkerEngineOptions {
  readonly spawn?: () => OffloadWorker
  readonly onRespawn?: () => void
}

interface Pending {
  readonly resolve: (value: unknown) => void
  readonly reject: (error: Error) => void
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function spawnStateWorker(paths: PlatformPaths): OffloadWorker {
  const worker = new Worker(join(__dirname, 'state-worker.js'), { workerData: { paths } })
  worker.unref()
  return worker
}

/** Spawned lazily, so the worker's copy of `process.env` carries the login-shell PATH. A crash fails every pending request and the next call respawns it. */
export function createWorkerEngine(ctx: Pick<Platform, 'clock' | 'paths'>, options: WorkerEngineOptions = {}): StateEngine & { readonly close: () => Promise<void> } {
  const spawn = options.spawn ?? (() => spawnStateWorker(ctx.paths))
  const now = (): Date => ctx.clock.now()
  const pending = new Map<number, Pending>()
  let worker: OffloadWorker | null = null
  let nextId = 0
  let crashed = false

  function stopped(current: OffloadWorker, reason: string): void {
    if (worker !== current) return
    worker = null
    crashed = true
    const error = new Error(`state worker stopped: ${reason}`)
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  function ensureWorker(): OffloadWorker {
    if (worker !== null) return worker
    const created = spawn()
    created.on('message', (response) => {
      const request = pending.get(response.id)
      if (request === undefined) return
      pending.delete(response.id)
      if (response.ok) request.resolve(response.value)
      else request.reject(new Error(response.message))
    })
    created.on('error', (error) => stopped(created, error.message))
    created.on('exit', (code) => stopped(created, `exited with code ${String(code)}`))
    worker = created
    if (crashed) {
      crashed = false
      // The new worker's cache is empty, so the caller must re-read every source rather than wait for each to fall due.
      queueMicrotask(() => options.onRespawn?.())
    }
    return created
  }

  function call<K extends OffloadOp>(op: K, params: OffloadParams[K]): Promise<OffloadValue[K]> {
    return new Promise<unknown>((resolve, reject) => {
      nextId += 1
      const id = nextId
      pending.set(id, { resolve, reject })
      try {
        ensureWorker().postMessage({ id, op, params })
      } catch (error) {
        pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }) as Promise<OffloadValue[K]>
  }

  const failedOutcome = (error: unknown): RefreshOutcome => ({ ok: false, at: now().toISOString(), error: reasonOf(error) })

  /** Stops the worker so nothing it was reading or writing outlives the app. */
  async function close(): Promise<void> {
    const current = worker
    if (current === null) return
    stopped(current, 'closed')
    crashed = false
    await current.terminate()
  }

  return {
    close,
    refreshSessions: (params) => call('refreshSessions', params).catch(failedOutcome),
    refreshWorktrees: (params) => call('refreshWorktrees', params).catch(failedOutcome),
    refreshDenials: (params) => call('refreshDenials', params).catch(failedOutcome),
    refreshGithub: (params) => call('refreshGithub', params).catch(failedOutcome),
    recordGithubFailure: (params) => call('recordGithubFailure', params).catch(() => undefined),
    recordItemStates: (params) => call('recordItemStates', params).catch(() => undefined),
    precheckGithub: (params) => call('precheckGithub', params).catch((error: unknown) => ({ ok: false, at: now().toISOString(), error: reasonOf(error) })),
    project: (params) => call('project', params),
    scanSessions: (params) => call('scanSessions', params).catch((error: unknown) => ({ ok: false, kind: 'sdk-failed', message: reasonOf(error), scannedAt: now().toISOString() })),
    listSessions: () => call('listSessions', undefined).catch((error: unknown) => ({ ok: false, kind: 'sdk-failed', message: reasonOf(error) })),
    search: (params) => call('search', params),
    tailOpen: (params) => call('tailOpen', params),
    tailPoll: (params) => call('tailPoll', params),
    tailClose: (params) => call('tailClose', params).catch(() => undefined),
    // A crashed or respawned worker starts with an empty cache anyway.
    forgetRepo: (params) => call('forgetRepo', params).catch(() => undefined),
  }
}
