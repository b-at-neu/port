// Reads and writes the version in the files a release bumps. The format comes from the basename; `null` is an unsupported format or a missing key.

// `[^\n]` rather than `.`, which stops at the `\r` of a CRLF file.
const HEADER = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#[^\n]*)?$/
const VERSION_LINE = /^(\s*version\s*=\s*)(["'])([^"']*)\2([^\n]*)$/

function basenameOf(path: string): string {
  return path.split('/').pop() ?? path
}

// Re-serializes with two-space indent and a trailing newline, so a bump diff touches only the version.
function writeJson(text: string, version: string): string | null {
  const manifest = parseManifest(text)
  return manifest === null ? null : `${JSON.stringify({ ...manifest, version }, null, 2)}\n`
}

function parseManifest(text: string): { version: string } | null {
  try {
    const manifest: unknown = JSON.parse(text)
    if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest) || typeof (manifest as { version?: unknown }).version !== 'string') return null
    return manifest as { version: string }
  } catch {
    return null
  }
}

// The first `version = "…"` line between the table header and the next one.
function tomlVersionLine(lines: readonly string[], table: string): number | null {
  let inside = false
  for (const [index, line] of lines.entries()) {
    const header = HEADER.exec(line)
    if (header !== null) {
      inside = !line.trimStart().startsWith('[[') && header[1] === table
      continue
    }
    if (inside && VERSION_LINE.test(line)) return index
  }
  return null
}

function tomlLocation(lines: readonly string[], tables: readonly string[]): number | null {
  for (const table of tables) {
    const index = tomlVersionLine(lines, table)
    if (index !== null) return index
  }
  return null
}

function tomlTables(name: string): readonly string[] {
  return name === 'Cargo.toml' ? ['package'] : ['project', 'tool.poetry']
}

function readToml(name: string, text: string): string | null {
  const lines = text.split('\n')
  const index = tomlLocation(lines, tomlTables(name))
  return index === null ? null : (VERSION_LINE.exec(lines[index] ?? '')?.[3] ?? null)
}

function writeToml(name: string, text: string, version: string): string | null {
  const lines = text.split('\n')
  const index = tomlLocation(lines, tomlTables(name))
  const match = index === null ? null : VERSION_LINE.exec(lines[index] ?? '')
  if (index === null || match === null) return null
  lines[index] = `${match[1] ?? ''}${match[2] ?? ''}${version}${match[2] ?? ''}${match[4] ?? ''}`
  return lines.join('\n')
}

/** Whether `readVersionIn` knows this file's format. */
export function isReadableVersionFile(path: string): boolean {
  const name = basenameOf(path)
  return name === 'VERSION' || name === 'Cargo.toml' || name === 'pyproject.toml' || name.endsWith('.json')
}

export function readVersionIn(path: string, text: string): string | null {
  const name = basenameOf(path)
  if (name === 'VERSION') return text.trim() === '' ? null : text.trim()
  if (name === 'Cargo.toml' || name === 'pyproject.toml') return readToml(name, text)
  if (name.endsWith('.json')) return parseManifest(text)?.version ?? null
  return null
}

export function writeVersionIn(path: string, text: string, version: string): string | null {
  const name = basenameOf(path)
  if (name === 'VERSION') return /\n$/.test(text) ? `${version}\n` : version
  if (name === 'Cargo.toml' || name === 'pyproject.toml') return writeToml(name, text, version)
  if (name.endsWith('.json')) return writeJson(text, version)
  return null
}
