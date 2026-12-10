import { invoke } from '@/renderer/data/invoke'
import type { ErrorSource } from '@/types/telemetry'
import { scrubError } from '@/utils/telemetry/errors'

/** Scrubs in the renderer, so a raw stack never crosses the bridge. Never throws. */
export function reportRendererError(source: ErrorSource, error: unknown): void {
  try {
    void invoke('telemetry.errorReport', { source, ...scrubError(error) }).catch(() => undefined)
  } catch {
    // Reporting must never create an error of its own.
  }
}

export function connectErrorReporting(target: Pick<Window, 'addEventListener'>): void {
  target.addEventListener('error', (event) => {
    // A cross-origin `Script error.` carries no error to scrub.
    if (event.error === null || event.error === undefined) return
    reportRendererError('window_error', event.error)
  })
  target.addEventListener('unhandledrejection', (event) => {
    reportRendererError('unhandled_rejection', event.reason)
  })
}
