// Updates in place through the native updater, and falls back to the downloader on any failure.
import type { AppContext } from '@/main/app/context'
import type { TrackProps } from '@/types/telemetry'
import type { AvailableRelease, NativeUpdater, RestartSeams, UpdateDownloader, UpdateDownloadState } from '@/types/update'

export interface InPlaceUpdaterParams {
  readonly release: () => AvailableRelease | null
  readonly fallback: UpdateDownloader
  readonly restart: RestartSeams
}

/** A restart the app has not quit for within this long is treated as stuck and offered again. */
const RESTART_TIMEOUT_MS = 120_000

export function createInPlaceUpdater(ctx: Pick<AppContext, 'updates' | 'clock' | 'telemetry'>, params: InPlaceUpdaterParams): UpdateDownloader {
  const { release: currentRelease, fallback, restart: restartSeams } = params
  let own: UpdateDownloadState = { kind: 'idle' }
  let fallbackVersion: string | null = null
  let inFlight: Promise<UpdateDownloadState> | null = null
  let nativeUpdater: NativeUpdater | null = null

  function native(): NativeUpdater {
    if (nativeUpdater !== null) return nativeUpdater
    const created = ctx.updates.native()
    created.onError((message) => {
      if (own.kind !== 'restarting') return
      const release = currentRelease()
      restartSeams.cancel()
      if (release !== null) void fallBack(release, message, { phase: 'install', reason: 'other' })
    })
    nativeUpdater = created
    return created
  }

  function expireRestart(): void {
    if (own.kind !== 'restarting') return
    if (ctx.clock.now().getTime() - Date.parse(own.startedAt) < RESTART_TIMEOUT_MS) return
    own = { kind: 'restart-pending', version: own.version, notesUrl: own.notesUrl, finishedAt: ctx.clock.now().toISOString() }
  }

  function state(): UpdateDownloadState {
    expireRestart()
    return currentRelease()?.version === fallbackVersion && fallbackVersion !== null ? fallback.state() : own
  }

  function fallBack(release: AvailableRelease, reason: string, failure: TrackProps<'update_failed'>): Promise<UpdateDownloadState> {
    console.warn('[update] in-place update failed, falling back', reason)
    ctx.telemetry.track('update_failed', failure)
    fallbackVersion = release.version
    own = { kind: 'idle' }
    return fallback.start()
  }

  async function restart(release: AvailableRelease): Promise<UpdateDownloadState> {
    if (!(await restartSeams.confirm())) {
      own = { kind: 'restart-pending', version: release.version, notesUrl: release.notesUrl, finishedAt: ctx.clock.now().toISOString() }
      return own
    }
    own = { kind: 'restarting', version: release.version, notesUrl: release.notesUrl, startedAt: ctx.clock.now().toISOString() }
    try {
      native().install()
    } catch (error) {
      restartSeams.cancel()
      return fallBack(release, error instanceof Error ? error.message : String(error), { phase: 'install', reason: 'other' })
    }
    return own
  }

  async function run(release: AvailableRelease, downloading: Extract<UpdateDownloadState, { kind: 'downloading' }>): Promise<UpdateDownloadState> {
    try {
      const updater = native()
      const info = await updater.check()
      if (info === null || info.version !== release.version) return await fallBack(release, 'no matching update', { phase: 'download', reason: 'not_found' })
      const base = { ...downloading, assetName: info.fileName }
      own = base
      await updater.download((transferred, total) => {
        own = { ...base, receivedBytes: transferred, totalBytes: total }
      })
      ctx.telemetry.track('update_downloaded', { to_version: release.version })
      return await restart(release)
    } catch (error) {
      return fallBack(release, error instanceof Error ? error.message : String(error), { phase: 'download', reason: 'other' })
    }
  }

  function settle(pending: Promise<UpdateDownloadState>): Promise<UpdateDownloadState> {
    const tracked = pending.then((next) => {
      inFlight = null
      return next
    })
    inFlight = tracked
    return tracked
  }

  function start(): Promise<UpdateDownloadState> {
    if (inFlight !== null) return inFlight
    expireRestart()
    const release = currentRelease()
    if (release === null) return Promise.resolve(state())
    if (fallbackVersion === release.version) return fallback.start()
    if (own.kind === 'restarting' && own.version === release.version) return Promise.resolve(own)
    if (own.kind === 'restart-pending' && own.version === release.version) return settle(restart(release))
    const downloading: Extract<UpdateDownloadState, { kind: 'downloading' }> = {
      kind: 'downloading',
      version: release.version,
      notesUrl: release.notesUrl,
      assetName: '',
      receivedBytes: 0,
      totalBytes: 0,
      startedAt: ctx.clock.now().toISOString(),
    }
    own = downloading
    return settle(run(release, downloading))
  }

  return { state, start, open: (reveal) => fallback.open(reveal) }
}
