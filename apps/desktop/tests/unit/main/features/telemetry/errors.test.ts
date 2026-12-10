import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { createErrorReporter, ERROR_EVENT_CAP, ERROR_REPEAT_WINDOW_MS, installMainErrorReporting } from '@/main/features/telemetry/errors'
import type { ScrubbedError } from '@/types/telemetry'

function setup() {
  let now = 1_000_000
  const track = vi.fn(() => true)
  const reporter = createErrorReporter({ telemetry: { track }, clock: { now: () => new Date(now) } })
  return { reporter, track, advance: (ms: number) => (now += ms) }
}

const error = (fingerprint: string): ScrubbedError => ({ error_class: 'Error', fingerprint, top_frame: null })

describe('createErrorReporter', () => {
  it('sends one event, suppresses the same fingerprint for 10 minutes, then sends again', () => {
    const { reporter, track, advance } = setup()
    reporter.report('main', 'uncaught_exception', error('a'.repeat(16)))
    reporter.report('main', 'uncaught_exception', error('a'.repeat(16)))
    expect(track).toHaveBeenCalledTimes(1)
    advance(ERROR_REPEAT_WINDOW_MS)
    reporter.report('main', 'uncaught_exception', error('a'.repeat(16)))
    expect(track).toHaveBeenCalledTimes(2)
  })

  it('sends at most the per-launch cap across distinct fingerprints', () => {
    const { reporter, track } = setup()
    for (let i = 0; i < 60; i++) reporter.report('renderer', 'window_error', error(i.toString(16).padStart(16, '0')))
    expect(track).toHaveBeenCalledTimes(ERROR_EVENT_CAP)
  })

  it('never throws when tracking does', () => {
    const reporter = createErrorReporter({ telemetry: { track: () => { throw new Error('x') } }, clock: { now: () => new Date() } })
    expect(() => reporter.report('main', 'uncaught_exception', error('b'.repeat(16)))).not.toThrow()
  })
})

const fakeProcess = () => new EventEmitter() as unknown as Pick<NodeJS.Process, 'on'> & EventEmitter

describe('installMainErrorReporting', () => {
  it('reports a monitored unhandled rejection as unhandled_rejection in the main area', () => {
    const { reporter, track } = setup()
    const proc = fakeProcess()
    installMainErrorReporting(proc, reporter)
    proc.emit('uncaughtExceptionMonitor', new TypeError('x'), 'unhandledRejection')
    expect(track).toHaveBeenCalledWith('app_error', expect.objectContaining({ area: 'main', source: 'unhandled_rejection', error_class: 'TypeError' }))
  })

  it('reports an uncaught exception as uncaught_exception', () => {
    const { reporter, track } = setup()
    const proc = fakeProcess()
    installMainErrorReporting(proc, reporter)
    proc.emit('uncaughtExceptionMonitor', new Error('x'), 'uncaughtException')
    expect(track).toHaveBeenCalledWith('app_error', expect.objectContaining({ source: 'uncaught_exception' }))
  })
})
