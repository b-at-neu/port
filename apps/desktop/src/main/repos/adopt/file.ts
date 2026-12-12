import type { FileChange } from '@/types/adoption'

export function changeOf(existing: string | null, content: string): FileChange {
  if (existing === null) return 'create'
  return existing === content ? 'none' : 'edit'
}

/** A leftover `{{name}}` is a build defect, so it throws; `${{ … }}` workflow expressions are not placeholders. */
export function fill(template: string, values: Readonly<Record<string, string>>): string {
  const filled = template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)
  const left = /\{\{\w+\}\}/.exec(filled)
  if (left !== null) throw new Error(`template placeholder ${left[0]} was not filled`)
  return filled
}

/** The first name that cannot sit inside a quoted workflow expression or shell string. */
export function unsafeLabel(names: readonly string[]): string | undefined {
  return names.find((name) => /['"`$\\\r\n]/.test(name))
}

export const unsafeLabelReason = (name: string): string => `The label ${name} can't go into a workflow safely. Rename it without quotes, backticks, $ or \\.`

/** `a`, `a and b`, `a, b and c`, each path backticked. */
export function listPaths(paths: readonly string[]): string {
  const quoted = paths.map((path) => `\`${path}\``)
  if (quoted.length <= 1) return quoted.join('')
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1] ?? ''}`
}
