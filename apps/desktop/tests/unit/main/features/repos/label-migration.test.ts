import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { labelMigrationPlan, runLabelMigration } from '@/main/features/repos/label-migration'
import { LEGACY_LABELS } from '@/main/repos/upgrade/legacy-labels'
import type { Platform } from '@/main/platform'
import type { ReadyEntry } from '@/types/actions'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { createFakePlatform } from '../../../../support/fake-platform'
import { readyEntry } from '../../../../support/repo-config'

const SEVEN = resolveDisplayVocabulary({}).labels.map((label) => label.name)

interface Item {
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  labels: string[]
}

interface World {
  readonly failAdd?: number
  /** The first add to this number reports success and changes nothing. */
  readonly dropAdd?: number
  readonly claudeMdUnreadable?: boolean
}

/** A repository that GitHub's label and item state answers from, and every `gh` write changes. */
function legacyRepository(world: World = {}) {
  const labels = new Map(LEGACY_LABELS.map((label) => [label.name, { name: label.name, color: label.name === 'approved' ? '166534' : '777777' }]))
  const items: Item[] = [
    { kind: 'issue', number: 11, labels: ['claude', 'ready'] },
    { kind: 'issue', number: 12, labels: ['claude', 'ready'] },
    { kind: 'issue', number: 13, labels: ['planning'] },
    { kind: 'issue', number: 20, labels: ['claude', 'in progress'] },
    { kind: 'pull-request', number: 30, labels: ['claude', 'blocked'] },
  ]
  let dropped = false
  const find = (name: string) => [...labels.values()].find((label) => label.name.toLowerCase() === name.toLowerCase())
  const connection = (kind: Item['kind'], name: string) => {
    const nodes = items.filter((item) => item.kind === kind && item.labels.some((label) => label.toLowerCase() === name.toLowerCase())).map((item) => ({ number: item.number, labels: { nodes: item.labels.map((label) => ({ name: label })) } }))
    return { totalCount: nodes.length, nodes }
  }

  const git: Platform['git'] = (args) => {
    if (args[0] === 'rev-parse' && args.includes('--git-common-dir')) return Promise.resolve({ ok: true, stdout: '.git\n', stderr: '' })
    if (args[0] === 'rev-parse') return Promise.resolve({ ok: true, stdout: 'sha\n', stderr: '' })
    const path = args[1]?.split(':')[1]
    if (args[0] === 'show' && path === '.claude/port.config.json') return Promise.resolve({ ok: true, stdout: JSON.stringify({ repo: 'o/a' }), stderr: '' })
    if (args[0] === 'show' && path === 'CLAUDE.md') {
      return Promise.resolve({ ok: false, kind: 'nonzero', code: world.claudeMdUnreadable === true ? 1 : 128, stdout: '', stderr: world.claudeMdUnreadable === true ? 'bad object' : 'path does not exist in origin/HEAD' })
    }
    return Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
  }

  const githubHttp: Platform['githubHttp'] = (request) => {
    const variables = (JSON.parse(request.body ?? '{}') as { variables: Record<string, string> }).variables
    const repository: Record<string, unknown> = {}
    for (const [alias, name] of Object.entries(variables)) {
      if (alias === 'owner' || alias === 'name') continue
      const label = find(name)
      repository[alias] = label === undefined ? null : alias.startsWith('o') ? { ...label, issues: connection('issue', label.name), pullRequests: connection('pull-request', label.name) } : label
    }
    return Promise.resolve({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data: { repository } }) })
  }

  const ok = { ok: true as const, stdout: '', stderr: '' }
  const ghWrite: Platform['ghWrite'] = (argv) => {
    const flag = (name: string): string | undefined => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)
    if (argv[0] === 'label' && argv[1] === 'create') {
      labels.set(argv[2] ?? '', { name: argv[2] ?? '', color: flag('--color') ?? '' })
    } else if (argv[0] === 'label' && argv[1] === 'edit') {
      const label = find(argv[2] ?? '')
      if (label === undefined) return Promise.resolve({ ok: false, kind: 'unknown', stdout: '', stderr: 'not found' })
      const renamed = flag('--name') ?? label.name
      labels.delete(label.name)
      labels.set(renamed, { name: renamed, color: flag('--color') ?? label.color })
      for (const item of items) item.labels = item.labels.map((name) => (name === label.name ? renamed : name))
    } else if (argv[0] === 'label' && argv[1] === 'delete') {
      labels.delete(argv[2] ?? '')
    } else {
      const number = Number(argv[2])
      if (number === world.failAdd) return Promise.resolve({ ok: false, kind: 'unknown', stdout: '', stderr: 'boom' })
      if (number === world.dropAdd && !dropped) {
        dropped = true
        return Promise.resolve(ok)
      }
      const item = items.find((candidate) => candidate.number === number)
      argv.forEach((value, index) => {
        if (value === '--add-label' && argv[index + 1] !== undefined) item?.labels.push(argv[index + 1] ?? '')
      })
    }
    return Promise.resolve(ok)
  }

  const dir = mkdtempSync(join(tmpdir(), 'label-migration-'))
  const platform = createFakePlatform()
  const ctx = { ...platform, git, githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir } }
  return { ctx, items, labelNames: () => [...labels.values()].map((label) => label.name) }
}

const entry = readyEntry({}, { repo: 'o/a', owner: 'o', name: 'a' })

describe('runLabelMigration', () => {
  it('migrates a legacy repository, and a second run changes nothing', async () => {
    const repo = legacyRepository()
    const first = await runLabelMigration(repo.ctx, entry)

    expect(first).toMatchObject({ ok: true, applied: { renamed: 3, deleted: 9 } })
    expect([...repo.labelNames()].sort()).toEqual([...SEVEN, 'auto plan', 'pr opened'].sort())
    expect(repo.items.filter((item) => [11, 12].includes(item.number)).every((item) => item.labels.includes('planning'))).toBe(true)

    const second = await runLabelMigration(repo.ctx, entry)
    expect(second).toMatchObject({ ok: true, applied: { renamed: 0, created: 0, recoloured: 0, itemsUpdated: 0, deleted: 0 } })
  })

  it('deletes nothing when an add fails', async () => {
    const repo = legacyRepository({ failAdd: 12 })
    const result = await runLabelMigration(repo.ctx, entry)
    expect(result).toMatchObject({ ok: false, step: 'add' })
    expect(repo.labelNames()).toContain('ready')
  })

  it('stops before deleting when the verify read still misses a successor, and a re-run completes', async () => {
    const repo = legacyRepository({ dropAdd: 12 })
    const result = await runLabelMigration(repo.ctx, entry)
    expect(result).toMatchObject({ ok: false, step: 'verify' })
    expect(repo.labelNames()).toContain('ready')

    expect(await runLabelMigration(repo.ctx, entry)).toMatchObject({ ok: true })
    expect(repo.labelNames()).not.toContain('ready')
  })
})

describe('labelMigrationPlan', () => {
  it('lists the plan without writing', async () => {
    const repo = legacyRepository()
    const reply = await labelMigrationPlan(repo.ctx, entry)
    expect(reply).toMatchObject({ ok: true, plan: { kept: [{ name: 'auto plan' }, { name: 'pr opened' }] } })
    expect(repo.labelNames()).toContain('claude')
  })

  it('fails closed when CLAUDE.md cannot be read', async () => {
    const reply = await labelMigrationPlan(legacyRepository({ claudeMdUnreadable: true }).ctx, entry)
    expect(reply).toMatchObject({ ok: false, kind: 'unreadable' })
  })

  it('refuses a Linear repository', async () => {
    const linear: ReadyEntry = readyEntry({}, { tracker: 'linear' })
    expect(await labelMigrationPlan(legacyRepository().ctx, linear)).toMatchObject({ ok: false, kind: 'linear' })
  })
})
