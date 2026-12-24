import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { CreateLabelsResult } from '@/types/adoption'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoId } from '@/utils/repos'
import { callAction, createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const ID = 'repo-a' as RepoId
const NAMES = resolveDisplayVocabulary({}).labels.map((label) => label.name)

interface World {
  readonly existing: readonly string[]
  readonly unreadable?: boolean
  readonly failOn?: string
}

function scenario(world: World) {
  const dir = mkdtempSync(join(tmpdir(), 'create-labels-'))
  const created: string[] = []
  const githubHttp: Platform['githubHttp'] = (request) => {
    if (world.unreadable === true) return Promise.resolve({ ok: false as const, kind: 'unknown' as const, status: 500, body: '', message: 'boom' })
    const variables = (JSON.parse(request.body ?? '{}') as { variables: Record<string, string> }).variables
    const repository: Record<string, unknown> = { merged: { nodes: [] } }
    for (const [alias, name] of Object.entries(variables)) {
      if (alias !== 'owner' && alias !== 'name') repository[alias] = world.existing.includes(name) ? { name } : null
    }
    return Promise.resolve({ ok: true as const, status: 200, headers: {}, body: JSON.stringify({ data: { repository } }) })
  }
  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    if (argv[2] === world.failOn) return Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr: 'rate limited' })
    created.push(argv[2] ?? '')
    return Promise.resolve({ ok: true as const, stdout: '', stderr: '' })
  }
  const platform = { githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir } }
  const run = (): Promise<CreateLabelsResult> => callAction(createTestContext({ repositories: [readyEntry()], platform }), 'repos.createLabels', { repoId: ID })
  return { run, created }
}

describe('repos.createLabels', () => {
  it('creates exactly the labels GitHub lacks', async () => {
    const s = scenario({ existing: NAMES.slice(0, 5) })
    const result = await s.run()
    expect(result).toEqual({ ok: true, created: NAMES.slice(5) })
    expect(s.created).toEqual(NAMES.slice(5))
  })

  it('creates nothing when every label exists', async () => {
    const s = scenario({ existing: NAMES })
    expect(await s.run()).toEqual({ ok: true, created: [] })
    expect(s.created).toEqual([])
  })

  it('creates nothing when the label read fails', async () => {
    const s = scenario({ existing: [], unreadable: true })
    expect(await s.run()).toMatchObject({ ok: false, kind: 'unreadable', created: [] })
    expect(s.created).toEqual([])
  })

  it('reports the labels created before a failure', async () => {
    const s = scenario({ existing: [], failOn: NAMES[2] })
    const result = await s.run()
    expect(result).toMatchObject({ ok: false, kind: 'failed', created: NAMES.slice(0, 2) })
    expect(result.ok ? '' : result.message).toContain(NAMES[2])
  })
})
