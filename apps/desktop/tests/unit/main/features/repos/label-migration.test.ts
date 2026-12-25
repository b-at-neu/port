import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { labelMigrationPlan, runLabelMigration } from '@/main/features/repos/label-migration'
import type { Platform } from '@/main/platform'
import type { ReadyEntry } from '@/types/actions'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { createFakePlatform } from '../../../../support/fake-platform'
import { legacyLabelWorld, type LabelWorldOptions } from '../../../../support/legacy-labels'
import { readyEntry } from '../../../../support/repo-config'

const SEVEN = resolveDisplayVocabulary({}).labels.map((label) => label.name)

/** A repository that GitHub's label and item state answers from, and every `gh` write changes. */
function legacyRepository(options: LabelWorldOptions = {}) {
  const world = legacyLabelWorld(options)
  const git: Platform['git'] = (args) => {
    if (args[0] === 'rev-parse' && args.includes('--git-common-dir')) return Promise.resolve({ ok: true, stdout: '.git\n', stderr: '' })
    return Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
  }
  const dir = mkdtempSync(join(tmpdir(), 'label-migration-'))
  const ctx = { ...createFakePlatform(), git, githubHttp: (request: Parameters<Platform['githubHttp']>[0]) => Promise.resolve(world.read(request)), ghWrite: (_repo: Parameters<Platform['ghWrite']>[0], argv: Parameters<Platform['ghWrite']>[1]) => Promise.resolve(world.write(argv)), paths: { userData: dir, temp: dir, logs: dir }, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
  return { ctx, items: world.items, labelNames: world.labelNames }
}

const entry = readyEntry({}, { repo: 'o/a', owner: 'o', name: 'a' })
const sources = { config: { repo: 'o/a' }, claudeMd: null }

describe('runLabelMigration', () => {
  it('migrates a legacy repository, and a second run changes nothing', async () => {
    const repo = legacyRepository()
    const first = await runLabelMigration(repo.ctx, entry, sources)

    expect(first).toMatchObject({ ok: true, applied: { renamed: 3, deleted: 9 } })
    expect([...repo.labelNames()].sort()).toEqual([...SEVEN, 'auto plan', 'pr opened'].sort())
    expect(repo.items.filter((item) => [11, 12].includes(item.number)).every((item) => item.labels.includes('planning'))).toBe(true)

    const second = await runLabelMigration(repo.ctx, entry, sources)
    expect(second).toMatchObject({ ok: true, applied: { renamed: 0, created: 0, recoloured: 0, itemsUpdated: 0, deleted: 0 } })
  })

  it('deletes nothing when an add fails', async () => {
    const repo = legacyRepository({ failAdd: 12 })
    const result = await runLabelMigration(repo.ctx, entry, sources)
    expect(result).toMatchObject({ ok: false, step: 'add' })
    expect(repo.labelNames()).toContain('ready')
  })

  it('stops before deleting when the verify read still misses a successor, and a re-run completes', async () => {
    const repo = legacyRepository({ dropAdd: 12 })
    const result = await runLabelMigration(repo.ctx, entry, sources)
    expect(result).toMatchObject({ ok: false, step: 'verify' })
    expect(repo.labelNames()).toContain('ready')

    expect(await runLabelMigration(repo.ctx, entry, sources)).toMatchObject({ ok: true })
    expect(repo.labelNames()).not.toContain('ready')
  })
})

describe('labelMigrationPlan', () => {
  it('lists the plan without writing', async () => {
    const repo = legacyRepository()
    const reply = await labelMigrationPlan(repo.ctx, entry, sources)
    expect(reply).toMatchObject({ ok: true, plan: { kept: [{ name: 'auto plan' }, { name: 'pr opened' }] } })
    expect(repo.labelNames()).toContain('claude')
  })

  it('refuses a Linear repository', async () => {
    const linear: ReadyEntry = readyEntry({}, { tracker: 'linear' })
    expect(await labelMigrationPlan(legacyRepository().ctx, linear, sources)).toMatchObject({ ok: false, kind: 'linear' })
  })
})
