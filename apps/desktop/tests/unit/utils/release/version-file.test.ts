import { describe, expect, it } from 'vitest'
import { readVersionIn, writeVersionIn } from '@/utils/release/version-file'

const CARGO = '[package]\nname = "port"\nversion = "1.0.0" # current\n\n[dependencies]\nversion = "9.9.9"\n'
const PYPROJECT = '[project]\nname = "port"\nversion = "1.0.0"\n'
const POETRY = '[tool.poetry]\nname = "port"\nversion = \'1.0.0\'\n'

const CASES: readonly { name: string; path: string; text: string; read: string | null; written: string | null }[] = [
  { name: 'JSON', path: 'package.json', text: '{"name":"port","version":"1.0.0"}', read: '1.0.0', written: `${JSON.stringify({ name: 'port', version: '1.1.0' }, null, 2)}\n` },
  { name: 'JSON without a version', path: 'package.json', text: '{"name":"port"}', read: null, written: null },
  { name: 'Cargo.toml keeps the comment and other tables', path: 'Cargo.toml', text: CARGO, read: '1.0.0', written: CARGO.replace('"1.0.0"', '"1.1.0"') },
  { name: 'Cargo.toml in a nested path with CRLF', path: 'crates/app/Cargo.toml', text: CARGO.replaceAll('\n', '\r\n'), read: '1.0.0', written: CARGO.replaceAll('\n', '\r\n').replace('"1.0.0"', '"1.1.0"') },
  { name: 'Cargo.toml with a workspace version', path: 'Cargo.toml', text: '[package]\nname = "port"\nversion.workspace = true\n', read: null, written: null },
  { name: 'pyproject.toml [project]', path: 'pyproject.toml', text: PYPROJECT, read: '1.0.0', written: PYPROJECT.replace('1.0.0', '1.1.0') },
  { name: 'pyproject.toml [tool.poetry] fallback keeps quote style', path: 'pyproject.toml', text: POETRY, read: '1.0.0', written: POETRY.replace('1.0.0', '1.1.0') },
  { name: 'pyproject.toml with a dynamic version', path: 'pyproject.toml', text: '[project]\nname = "port"\ndynamic = ["version"]\n', read: null, written: null },
  { name: 'VERSION with a trailing newline', path: 'VERSION', text: '1.0.0\n', read: '1.0.0', written: '1.1.0\n' },
  { name: 'VERSION without a trailing newline', path: 'VERSION', text: '1.0.0', read: '1.0.0', written: '1.1.0' },
  { name: 'an unknown file', path: 'Cargo.lock', text: 'version = "1.0.0"\n', read: null, written: null },
]

describe('version files', () => {
  it.each(CASES)('reads $name', ({ path, text, read }) => {
    expect(readVersionIn(path, text)).toBe(read)
  })

  it.each(CASES)('writes $name', ({ path, text, written }) => {
    expect(writeVersionIn(path, text, '1.1.0')).toBe(written)
  })
})
