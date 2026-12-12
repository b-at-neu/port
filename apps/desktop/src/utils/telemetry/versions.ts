// Pure parsers for the tool versions sent with the launch events. Anything unreadable is null, never a guess.
import type { ToolVersions } from '@/types/telemetry'
import { SEMVER } from '@/utils/telemetry/properties'

const VERSION_IN = /\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?/
const MAX_LENGTH = 32
const PORT_PLUGIN_ID = 'port@port'

export const NO_TOOL_VERSIONS: ToolVersions = { claude_version: null, gh_version: null, git_version: null, plugin_version: null }

export function versionIn(text: string): string | null {
  const found = VERSION_IN.exec(text)?.[0]
  if (found === undefined || found.length > MAX_LENGTH || !SEMVER.test(found)) return null
  return found
}

function installedList(parsed: unknown): readonly unknown[] {
  if (Array.isArray(parsed)) return parsed
  if (typeof parsed === 'object' && parsed !== null && 'installed' in parsed && Array.isArray(parsed.installed)) return parsed.installed
  return []
}

export function portPluginVersion(stdout: string): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return null
  }
  for (const entry of installedList(parsed)) {
    if (typeof entry !== 'object' || entry === null || !('id' in entry) || entry.id !== PORT_PLUGIN_ID) continue
    return 'version' in entry && typeof entry.version === 'string' ? versionIn(entry.version) : null
  }
  return null
}
