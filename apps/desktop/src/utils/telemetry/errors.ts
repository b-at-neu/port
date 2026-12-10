import type { ScrubbedError } from '@/types/telemetry'
import { FRAME } from '@/utils/telemetry/catalog'
import { ERROR_CLASSES } from '@/utils/telemetry/properties'

const FINGERPRINT_FRAMES = 5
const FNV_OFFSET = 0xcbf29ce484222325n
const FNV_PRIME = 0x100000001b3n
const MASK_64 = 0xffffffffffffffffn

export interface AppFrame {
  readonly path: string
  readonly line: number
  readonly column: number
}

type ErrorClass = (typeof ERROR_CLASSES)[number]

function isErrorClass(name: string): name is ErrorClass {
  return (ERROR_CLASSES as readonly string[]).includes(name)
}

export function errorClassOf(value: unknown): ScrubbedError['error_class'] {
  if (typeof value !== 'object' || value === null) return 'other'
  const name: unknown = (value as { name?: unknown }).name
  return typeof name === 'string' && isErrorClass(name) ? name : 'other'
}

function appPath(location: string): string | null {
  const noQuery = location.replace(/\?[^:]*/, '').replace(/\\/g, '/')
  const outAt = noQuery.lastIndexOf('/out/')
  const srcAt = noQuery.lastIndexOf('/src/')
  const at = outAt >= 0 ? outAt : srcAt
  if (at < 0) return null
  const path = noQuery.slice(at + 1)
  return path.includes('node_modules/') ? null : path.toLowerCase()
}

function frameOf(line: string): AppFrame | null {
  const parenthesised = /\(([^()]*)\)\s*$/.exec(line)
  const raw = parenthesised?.[1] ?? line.replace(/^\s*at\s+/, '')
  const located = /^(.*):(\d+):(\d+)$/.exec(raw.trim())
  if (located === null) return null
  const path = appPath(located[1] ?? '')
  if (path === null) return null
  const frame = { path, line: Number(located[2]), column: Number(located[3]) }
  return FRAME.test(`${frame.path}:${frame.line}`) ? frame : null
}

/** Only `at …` lines are read, so the message on a V8 stack's first line never is. */
export function appFrames(stack: string | undefined): AppFrame[] {
  if (stack === undefined) return []
  const frames: AppFrame[] = []
  for (const line of stack.split('\n')) {
    if (!/^\s*at\s/.test(line)) continue
    const frame = frameOf(line)
    if (frame !== null) frames.push(frame)
  }
  return frames
}

export function fingerprintOf(errorClass: string, frames: readonly AppFrame[]): string {
  const parts = frames.slice(0, FINGERPRINT_FRAMES).map((f) => `${f.path}:${f.line}:${f.column}`)
  const text = parts.length === 0 ? `${errorClass}|no-frames` : [errorClass, ...parts].join('|')
  let hash = FNV_OFFSET
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & MASK_64
  }
  return hash.toString(16).padStart(16, '0')
}

function stackOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const stack: unknown = (value as { stack?: unknown }).stack
  return typeof stack === 'string' ? stack : undefined
}

export function scrubError(value: unknown): ScrubbedError {
  try {
    const error_class = errorClassOf(value)
    const frames = appFrames(stackOf(value))
    const first = frames[0]
    return {
      error_class,
      fingerprint: fingerprintOf(error_class, frames),
      top_frame: first === undefined ? null : `${first.path}:${first.line}`,
    }
  } catch {
    return { error_class: 'other', fingerprint: fingerprintOf('other', []), top_frame: null }
  }
}
