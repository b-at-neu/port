// The newest model per family port knows about, the stored readings, and the rule that compares the two.
import { z } from 'zod'
import type { RuntimePreflight } from '@/types/runtime'

export type ModelFamily = 'opus' | 'sonnet' | 'haiku'

export interface ModelVersion {
  readonly family: string
  readonly major: number
  readonly minor: number
}

export interface NewestModel extends ModelVersion {
  readonly family: ModelFamily
}

/** The only list, in the order warnings name families. */
export const NEWEST_MODELS: readonly NewestModel[] = [
  { family: 'opus', major: 5, minor: 6 },
  { family: 'sonnet', major: 5, minor: 6 },
  { family: 'haiku', major: 5, minor: 5 },
]

const CURRENT_ORDER = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/
const OLD_ORDER = /^claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?(?:\[1m\])?$/

export function parseModelId(id: string): ModelVersion | null {
  const current = CURRENT_ORDER.exec(id)
  if (current !== null) return { family: current[1] ?? '', major: Number(current[2]), minor: Number(current[3] ?? 0) }
  const old = OLD_ORDER.exec(id)
  if (old !== null) return { family: old[3] ?? '', major: Number(old[1]), minor: Number(old[2] ?? 0) }
  return null
}

/** `false` means the request names an exact ID, which says nothing about what a nickname resolves to. */
export function isNickname(requested: string): boolean {
  return /^[a-z]+(\[1m\])?$/i.test(requested) && !/^inherit(\[1m\])?$/i.test(requested)
}

const readingSchema = z.object({
  requested: z.string(),
  reported: z.string(),
  cliVersion: z.string(),
  startedAt: z.string(),
})
export type ModelReading = z.infer<typeof readingSchema>

export const modelReadingsSchema = z.object({ opus: readingSchema.optional(), sonnet: readingSchema.optional(), haiku: readingSchema.optional() })
export type ModelReadings = z.infer<typeof modelReadingsSchema>

export const MODEL_READINGS_VERSION = 1
export const modelReadingsFileSchema = z.object({ version: z.literal(MODEL_READINGS_VERSION), readings: modelReadingsSchema })
export type ModelReadingsFile = z.infer<typeof modelReadingsFileSchema>

function newestOf(family: string): NewestModel | undefined {
  return NEWEST_MODELS.find((model) => model.family === family)
}

function sameReading(a: ModelReading, b: ModelReading): boolean {
  return a.requested === b.requested && a.reported === b.reported && a.cliVersion === b.cliVersion && a.startedAt === b.startedAt
}

/** Returns `readings` itself when `reading` must not replace anything: the most recently started session of a family decides. */
export function withReading(readings: ModelReadings, reading: ModelReading): ModelReadings {
  if (!isNickname(reading.requested)) return readings
  const parsed = parseModelId(reading.reported)
  const newest = parsed === null ? undefined : newestOf(parsed.family)
  if (newest === undefined) return readings
  const stored = readings[newest.family]
  if (stored !== undefined && (Date.parse(stored.startedAt) > Date.parse(reading.startedAt) || sameReading(stored, reading))) return readings
  return { ...readings, [newest.family]: reading }
}

function cliVersionCore(version: string): string {
  return /\d+\.\d+\.\d+/.exec(version)?.[0] ?? version
}

export function sameCliVersion(a: string, b: string): boolean {
  return cliVersionCore(a) === cliVersionCore(b)
}

export interface OlderModel {
  readonly reported: ModelVersion & { readonly family: ModelFamily }
  readonly newest: NewestModel
}

export function olderModels(readings: ModelReadings, preflight: RuntimePreflight | undefined): readonly OlderModel[] {
  if (preflight === undefined || (preflight.diagnosis !== 'verified' && preflight.diagnosis !== 'unverified')) return []
  const installed = preflight.version?.raw ?? null
  return NEWEST_MODELS.flatMap((newest) => {
    const reading = readings[newest.family]
    if (reading === undefined || (installed !== null && !sameCliVersion(reading.cliVersion, installed))) return []
    const parsed = parseModelId(reading.reported)
    if (parsed === null) return []
    const older = parsed.major < newest.major || (parsed.major === newest.major && parsed.minor < newest.minor)
    return older ? [{ reported: { ...parsed, family: newest.family }, newest }] : []
  })
}
