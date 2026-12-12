import { z } from 'zod'

export type PropertyKind =
  | 'enum'
  | 'enum-or-other'
  | 'boolean'
  | 'count'
  | 'bucket'
  | 'version'
  | 'id'

export const telemetryKinds = z.registry<{ kind: PropertyKind }>()

function register<T extends z.ZodType>(schema: T, kind: PropertyKind): T {
  telemetryKinds.add(schema, { kind })
  return schema
}

export function oneOf<const V extends readonly [string, ...string[]]>(values: V) {
  return register(z.enum(values), 'enum')
}

export function oneOfOrOther<const V extends readonly [string, ...string[]]>(values: V) {
  return register(z.enum([...values, 'other'] as [...V, 'other']).catch('other'), 'enum-or-other')
}

export function flag() {
  return register(z.boolean(), 'boolean')
}

export function count() {
  return register(z.int().nonnegative(), 'count')
}

export interface Bucket {
  readonly label: string
  readonly max: number
}

export function bucket<const B extends readonly Bucket[]>(buckets: B) {
  const labels = buckets.map((b) => b.label) as [B[number]['label'], ...B[number]['label'][]]
  return register(z.enum(labels), 'bucket')
}

export function version(pattern: RegExp) {
  return register(z.string().regex(pattern).max(32), 'version')
}

export function id(pattern: RegExp) {
  return register(z.string().regex(pattern).max(64), 'id')
}

export function installId() {
  return register(z.uuid(), 'id')
}

export function bucketOf<const B extends readonly [Bucket, ...Bucket[]]>(
  buckets: B,
  n: number,
): B[number]['label'] {
  const [first, ...rest] = buckets
  const last = rest.at(-1) ?? first
  return (buckets.find((b) => b.max >= n) ?? last).label
}

export const COUNT_BUCKETS = [
  { label: '0', max: 0 },
  { label: '1', max: 1 },
  { label: '2-5', max: 5 },
  { label: '6-20', max: 20 },
  { label: '21-100', max: 100 },
  { label: '100+', max: Infinity },
] as const

export const DURATION_BUCKETS = [
  { label: '<10s', max: 9.999 },
  { label: '10s-1m', max: 60 },
  { label: '1-5m', max: 300 },
  { label: '5-15m', max: 900 },
  { label: '15-60m', max: 3600 },
  { label: '1-4h', max: 14400 },
  { label: '4h+', max: Infinity },
] as const

export const COST_BUCKETS = [
  { label: '0', max: 0 },
  { label: '<0.10', max: 0.0999 },
  { label: '0.10-1', max: 1 },
  { label: '1-5', max: 5 },
  { label: '5-20', max: 20 },
  { label: '20+', max: Infinity },
] as const

export const TOKEN_BUCKETS = [
  { label: '0', max: 0 },
  { label: '<10k', max: 9_999 },
  { label: '10k-100k', max: 100_000 },
  { label: '100k-1M', max: 1_000_000 },
  { label: '1M-10M', max: 10_000_000 },
  { label: '10M+', max: Infinity },
] as const

export const KNOWN_BINARIES = [
  'git', 'gh', 'node', 'pnpm', 'npm', 'npx', 'yarn', 'grep', 'find', 'ls', 'wc', 'cat', 'head',
  'tail', 'sed', 'awk', 'echo', 'jq', 'python', 'python3', 'perl', 'sh', 'bash', 'cd', 'curl',
  'rm', 'mv', 'cp', 'mkdir', 'xargs', 'tee', 'cut', 'diff', 'which', 'base64', 'powershell',
  'pwsh', 'cmd',
] as const

export const ERROR_CLASSES = [
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'ZodError',
  'AbortError',
] as const

export const FRAME =
  /^[a-z0-9_-][a-z0-9_.-]*(\/[a-z0-9_-][a-z0-9_.-]*)*\.(ts|tsx|js|mjs):\d+$/

export const DENIAL_RULES = [
  'not_allowlisted',
  'deny_list',
  'compound_command',
  'env_prefix',
  'session_required_path',
  'label_write',
  'issue_body_write',
] as const

export const TOOLS = [
  'Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'NotebookEdit',
] as const

export const SCREENS = [
  'transcript', 'settings', 'search', 'setup', 'history', 'releases', 'backlog', 'repositories',
  'needs-you', 'board', 'session',
] as const

export const ACTION_NAME = /^[a-z][a-zA-Z-]*\.[a-z][a-zA-Z-]*$/

export const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/

export const commonPropertiesSchema = z.object({
  app_version: version(SEMVER),
  os_family: oneOf(['macos', 'windows', 'linux']),
  os_version: version(/^\d+(\.\d+){1,3}$/),
  cpu_arch: oneOfOrOther(['x64', 'arm64', 'ia32', 'arm']),
  channel: oneOf(['release', 'dev']),
  electron_version: version(SEMVER),
  install_id: installId(),
})
