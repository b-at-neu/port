import { describe, expect, it, vi } from 'vitest'
import type { ErrorReporter } from '@/types/telemetry'
import { callAction, createTestContext } from '../../../../support/context'

const input = { source: 'window_error', error_class: 'TypeError', fingerprint: 'a'.repeat(16), top_frame: null } as const

describe('telemetry.errorReport', () => {
  it('reports one renderer error through the shared reporter', async () => {
    const report = vi.fn()
    const errorReports: ErrorReporter = { report }
    await callAction(createTestContext({ errorReports }), 'telemetry.errorReport', input)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith('renderer', 'window_error', { error_class: 'TypeError', fingerprint: 'a'.repeat(16), top_frame: null })
  })

  it('rejects extra keys', async () => {
    const report = vi.fn()
    const ctx = createTestContext({ errorReports: { report } })
    await expect(callAction(ctx, 'telemetry.errorReport', { ...input, message: 'secret' } as never)).rejects.toThrow()
    expect(report).not.toHaveBeenCalled()
  })
})
