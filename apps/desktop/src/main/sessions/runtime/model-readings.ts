// model-readings.json's only writer. A file this build cannot read for an I/O reason is never overwritten; a malformed or newer-version one starts empty, so the warning waits for the next session.
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { Platform } from '@/main/platform'
import { MODEL_READINGS_VERSION, modelReadingsFileSchema, withReading } from '@/utils/runtime/models'
import type { ModelReading, ModelReadings, ModelReadingsFile } from '@/utils/runtime/models'

export const MODEL_READINGS_FILE = 'model-readings.json'

export interface ModelReadingStore {
  readonly ready: Promise<void>
  readonly list: () => ModelReadings
  /** Resolves to whether anything changed. */
  readonly record: (reading: ModelReading) => Promise<boolean>
}

export function createModelReadings(ctx: Pick<Platform, 'fs' | 'paths'>): ModelReadingStore {
  const path = pathOps.join(ctx.paths.userData, MODEL_READINGS_FILE)
  const empty: ModelReadingsFile = { version: MODEL_READINGS_VERSION, readings: {} }
  const store = createJsonStore({
    file: path,
    version: MODEL_READINGS_VERSION,
    schema: modelReadingsFileSchema,
    initial: empty,
    unreadable: 'reset',
    fs: { readJson: ctx.fs.readJson, writeJsonAtomic: ctx.fs.writeJsonAtomic },
  })
  let file = empty
  let writable = true

  async function load(): Promise<void> {
    await store.load()
    const status = store.status()
    if (status.kind === 'unreadable') {
      if (status.reason === 'io') {
        writable = false
        console.error(`[model-readings] could not read ${path}: ${status.message} — leaving it untouched this launch`)
      } else {
        console.error(`[model-readings] ${path} is malformed or was written by a newer version of Port — starting over`)
      }
    }
    file = store.value()
  }

  const ready = load()

  return {
    ready,
    list: () => file.readings,
    async record(reading) {
      await ready
      const next = withReading(file.readings, reading)
      if (next === file.readings) return false
      file = { ...file, readings: next }
      if (writable) {
        const result = await store.write(file)
        if (!result.ok) console.error(`[model-readings] could not write ${path}: ${result.message}`)
      }
      return true
    },
  }
}
