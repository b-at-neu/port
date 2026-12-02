import { LEGACY_LABELS } from '@/main/repos/upgrade/legacy-labels'
import type { Platform } from '@/main/platform'

export interface LabelItem {
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  labels: string[]
}

export interface LabelWorldOptions {
  readonly failAdd?: number
  /** The first add to this number reports success and changes nothing. */
  readonly dropAdd?: number
}

type Written = Awaited<ReturnType<Platform['ghWrite']>>

/** A repository's label and item state: the GraphQL reads answer from it, and `label`/`issue`/`pr` writes change it. */
export function legacyLabelWorld(options: LabelWorldOptions = {}) {
  const labels = new Map(LEGACY_LABELS.map((label) => [label.name, { name: label.name, color: label.name === 'approved' ? '166534' : '777777' }]))
  const items: LabelItem[] = [
    { kind: 'issue', number: 11, labels: ['claude', 'ready'] },
    { kind: 'issue', number: 12, labels: ['claude', 'ready'] },
    { kind: 'issue', number: 13, labels: ['planning'] },
    { kind: 'issue', number: 20, labels: ['claude', 'in progress'] },
    { kind: 'pull-request', number: 30, labels: ['claude', 'blocked'] },
  ]
  let dropped = false
  const find = (name: string) => [...labels.values()].find((label) => label.name.toLowerCase() === name.toLowerCase())
  const connection = (kind: LabelItem['kind'], name: string) => {
    const nodes = items.filter((item) => item.kind === kind && item.labels.some((label) => label.toLowerCase() === name.toLowerCase())).map((item) => ({ number: item.number, labels: { nodes: item.labels.map((label) => ({ name: label })) } }))
    return { totalCount: nodes.length, nodes }
  }

  const read = (request: { readonly body?: string }) => {
    const variables = (JSON.parse(request.body ?? '{}') as { variables: Record<string, string> }).variables
    const repository: Record<string, unknown> = {}
    for (const [alias, name] of Object.entries(variables)) {
      if (alias === 'owner' || alias === 'name') continue
      const label = find(name)
      repository[alias] = label === undefined ? null : alias.startsWith('o') ? { ...label, issues: connection('issue', label.name), pullRequests: connection('pull-request', label.name) } : label
    }
    return { ok: true as const, status: 200, headers: {}, body: JSON.stringify({ data: { repository } }) }
  }

  const ok = { ok: true as const, stdout: '', stderr: '' }
  const write = (argv: readonly string[]): Written => {
    const flag = (name: string): string | undefined => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)
    if (argv[0] === 'label' && argv[1] === 'create') {
      labels.set(argv[2] ?? '', { name: argv[2] ?? '', color: flag('--color') ?? '' })
    } else if (argv[0] === 'label' && argv[1] === 'edit') {
      const label = find(argv[2] ?? '')
      if (label === undefined) return { ok: false, kind: 'unknown', stdout: '', stderr: 'not found' }
      const renamed = flag('--name') ?? label.name
      labels.delete(label.name)
      labels.set(renamed, { name: renamed, color: flag('--color') ?? label.color })
      for (const item of items) item.labels = item.labels.map((name) => (name === label.name ? renamed : name))
    } else if (argv[0] === 'label' && argv[1] === 'delete') {
      labels.delete(argv[2] ?? '')
    } else {
      const number = Number(argv[2])
      if (number === options.failAdd) return { ok: false, kind: 'unknown', stdout: '', stderr: 'boom' }
      if (number === options.dropAdd && !dropped) {
        dropped = true
        return ok
      }
      const item = items.find((candidate) => candidate.number === number)
      argv.forEach((value, index) => {
        if (value === '--add-label' && argv[index + 1] !== undefined) item?.labels.push(argv[index + 1] ?? '')
      })
    }
    return ok
  }

  return { read, write, items, labelNames: () => [...labels.values()].map((label) => label.name) }
}
