import type { Clock } from '@/types/platform'
import type { ErrorReporter, Telemetry } from '@/types/telemetry'
import { scrubError } from '@/utils/telemetry/errors'

export const ERROR_REPEAT_WINDOW_MS = 10 * 60_000
export const ERROR_EVENT_CAP = 50

export function createErrorReporter({
  telemetry,
  clock,
}: {
  readonly telemetry: Pick<Telemetry, 'track'>
  readonly clock: Pick<Clock, 'now'>
}): ErrorReporter {
  const sentAt = new Map<string, number>()
  let sent = 0
  return {
    report(area, source, error) {
      try {
        if (sent >= ERROR_EVENT_CAP) return
        const now = clock.now().getTime()
        const last = sentAt.get(error.fingerprint)
        if (last !== undefined && now - last < ERROR_REPEAT_WINDOW_MS) return
        sentAt.set(error.fingerprint, now)
        sent += 1
        telemetry.track('app_error', { area, source, ...error })
      } catch {
        // Reporting must never create an error of its own.
      }
    },
  }
}

export function installMainErrorReporting(proc: Pick<NodeJS.Process, 'on'>, reporter: ErrorReporter): void {
  proc.on('uncaughtExceptionMonitor', (error, origin) => {
    reporter.report('main', origin === 'unhandledRejection' ? 'unhandled_rejection' : 'uncaught_exception', scrubError(error))
  })
  proc.on('unhandledRejection', (reason) => {
    console.error('[main] unhandled rejection', reason)
    reporter.report('main', 'unhandled_rejection', scrubError(reason))
  })
}
