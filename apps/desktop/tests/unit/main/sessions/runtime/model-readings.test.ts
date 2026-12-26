import { afterEach, describe, expect, it, vi } from 'vitest'
import { createModelReadings, MODEL_READINGS_FILE } from '@/main/sessions/runtime/model-readings'
import type { ModelReading } from '@/utils/runtime/models'
import { createFakePlatform, type FakePlatform } from '../../../../support/fake-platform'

const READING: ModelReading = { requested: 'sonnet', reported: 'claude-sonnet-4-6', cliVersion: '2.1.3', startedAt: '2026-12-01T10:00:00.000Z' }

function pathIn(platform: FakePlatform): string {
  return `${platform.paths.userData}/${MODEL_READINGS_FILE}`
}

afterEach(() => vi.restoreAllMocks())

describe('model readings store', () => {
  it('keeps a reading across a reload', async () => {
    const platform = createFakePlatform()
    expect(await createModelReadings(platform).record(READING)).toBe(true)

    const reloaded = createModelReadings(platform)
    await reloaded.ready
    expect(reloaded.list()).toEqual({ sonnet: READING })
    expect(await reloaded.record(READING)).toBe(false)
  })

  it('starts empty from a malformed file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const platform = createFakePlatform()
    await platform.fs.writeText(pathIn(platform), 'not json')

    const store = createModelReadings(platform)
    await store.ready
    expect(store.list()).toEqual({})
  })

  it('never overwrites a file it could not read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const platform = createFakePlatform()
    const writeJsonAtomic = vi.fn(platform.fs.writeJsonAtomic)
    const failing: FakePlatform = { ...platform, fs: { ...platform.fs, writeJsonAtomic, readJson: () => Promise.resolve({ ok: false as const, kind: 'permission-denied' as const, message: 'EACCES' }) } }

    const store = createModelReadings(failing)
    expect(await store.record(READING)).toBe(true)
    expect(store.list()).toEqual({ sonnet: READING })
    expect(writeJsonAtomic).not.toHaveBeenCalled()
  })
})
