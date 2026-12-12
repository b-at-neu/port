// The `release` block of `.claude/port.config.json` at the default ref — a violated path falls back to its default, an unreadable file fails the read.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { CONFIG_DEFAULTS, validateConfig } from '@/main/repos/config/schema'
import type { RefReader } from '@/main/repos/config/effective'
import type { ReleaseConfigRead } from '@/types/release'

interface LooseRelease {
  readonly versionSource?: unknown
  readonly versionFiles?: unknown
  readonly versionCommand?: unknown
}

function releaseBlockOf(value: unknown): LooseRelease {
  const block = typeof value === 'object' && value !== null ? (value as { release?: unknown }).release : undefined
  return typeof block === 'object' && block !== null ? block : {}
}

function isViolated(violated: ReadonlySet<string>, path: string): boolean {
  return [...violated].some((candidate) => candidate === path || candidate.startsWith(`${path}/`) || candidate === '/release')
}

function notesGuideOf(value: unknown, violated: ReadonlySet<string>): string | null {
  const docs = typeof value === 'object' && value !== null ? (value as { docs?: unknown }).docs : undefined
  const guide = typeof docs === 'object' && docs !== null ? (docs as { release?: unknown }).release : undefined
  if ([...violated].some((path) => path === '/docs' || path.startsWith('/docs/release'))) return null
  return typeof guide === 'string' && guide.trim() !== '' ? guide : null
}

function pick<T>(raw: unknown, path: string, violated: ReadonlySet<string>, fallback: T): T {
  return isViolated(violated, path) || raw === undefined ? fallback : (raw as T)
}

export async function readReleaseConfig(read: RefReader): Promise<ReleaseConfigRead> {
  const file = await read(CONFIG_PATH)
  if (!file.ok) return { ok: false, message: `Couldn't read ${CONFIG_PATH}: ${file.message}` }

  let value: unknown
  try {
    value = JSON.parse(file.text)
  } catch (error) {
    return { ok: false, message: `${CONFIG_PATH} is not valid JSON: ${error instanceof Error ? error.message : String(error)}` }
  }

  const violated = new Set(validateConfig(value).violations.map((violation) => violation.path))
  const block = releaseBlockOf(value)
  const defaults = CONFIG_DEFAULTS.release
  const source = pick<unknown>(block.versionSource, '/release/versionSource', violated, defaults.versionSource)
  return {
    ok: true,
    config: {
      versionSource: source === 'package' ? 'package' : 'tags',
      versionFiles: pick(block.versionFiles, '/release/versionFiles', violated, defaults.versionFiles),
      versionCommand: pick(block.versionCommand, '/release/versionCommand', violated, defaults.versionCommand),
      notesGuide: notesGuideOf(value, violated),
    },
  }
}
