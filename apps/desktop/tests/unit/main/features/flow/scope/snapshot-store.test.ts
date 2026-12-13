import { describe, expect, it } from 'vitest'
import { createScopeGate } from '@/main/features/flow/scope/gate'
import { createScopeSnapshots } from '@/main/features/flow/scope/snapshot-store'
import { createFakePlatform } from '../../../../../support/fake-platform'

const FILE = '/test/userData/scope-snapshots.json'
const keys = { parse: () => null, render: (number: number) => `#${String(number)}` }
const gate = createScopeGate(keys).snapshot()

async function setup(file?: string) {
  const platform = createFakePlatform()
  if (file !== undefined) await platform.fs.writeText(FILE, file)
  return { platform, store: createScopeSnapshots(platform) }
}

describe('scope snapshot store', () => {
  it('finds nothing in a missing file', async () => {
    const { store } = await setup()
    expect(await store.find('s1')).toBeNull()
  })

  it('saves, finds and drops by session id', async () => {
    const { store } = await setup()
    store.save('s1', { runKey: 'scope-a', gate })
    expect(await store.find('s1')).toEqual({ runKey: 'scope-a', gate })
    expect(await store.find('s2')).toBeNull()
    store.drop('s1')
    expect(await store.find('s1')).toBeNull()
  })

  it('finds nothing in a malformed file and replaces it on the next save', async () => {
    const { platform, store } = await setup('{')
    expect(await store.find('s1')).toBeNull()
    store.save('s1', { runKey: 'scope-a', gate })
    expect(await store.find('s1')).toMatchObject({ runKey: 'scope-a' })
    expect((await platform.fs.readJson(FILE)).ok).toBe(true)
  })

  it('finds nothing in a file from a newer version', async () => {
    const { store } = await setup(JSON.stringify({ version: 2, sessions: { s1: { runKey: 'scope-a', savedAt: 'x', gate } } }))
    expect(await store.find('s1')).toBeNull()
  })

  it.each([
    ['a missing run key', { savedAt: 'x', gate }],
    ['an empty run key', { runKey: '', savedAt: 'x', gate }],
    ['a missing stamp', { runKey: 'scope-a', gate }],
    ['not an object', 'text'],
  ])('reads %s as no snapshot while leaving the other entries readable', async (_name, bad) => {
    const { store } = await setup(JSON.stringify({ version: 1, sessions: { bad, good: { runKey: 'scope-b', savedAt: 'x', gate } } }))
    expect(await store.find('bad')).toBeNull()
    expect(await store.find('good')).toEqual({ runKey: 'scope-b', gate })
  })

  it('keeps the 50 newest entries', async () => {
    const { platform, store } = await setup()
    for (let index = 0; index < 51; index += 1) {
      store.save(`s${String(index)}`, { runKey: `scope-${String(index)}`, gate })
      platform.clock.advance(1_000)
    }
    expect(await store.find('s0')).toBeNull()
    expect(await store.find('s1')).not.toBeNull()
    expect(await store.find('s50')).not.toBeNull()
  })
})
