import { describe, expect, it } from 'vitest'
import { createStackApprovals, STACK_APPROVALS_FILE } from '@/main/pipeline/stack-approvals/store'
import { createFakePlatform } from '../../../../support/fake-platform'
import type { FakePlatform } from '../../../../support/fake-platform'
import { REPO } from '../../../../support/tickets'

const pathOf = (platform: FakePlatform) => `${platform.paths.userData}/${STACK_APPROVALS_FILE}`

describe('stack approvals store', () => {
  it('reads nothing approved from an absent file', async () => {
    const approvals = createStackApprovals(createFakePlatform())
    await approvals.ready
    expect(approvals.get(REPO, 11)).toBeUndefined()
  })

  it('persists an approval for the next store over the same fs, and clears it', async () => {
    const platform = createFakePlatform()
    await createStackApprovals(platform).approve(REPO, 11, 10)

    const second = createStackApprovals(platform)
    await second.ready
    expect(second.get(REPO, 11)).toBe(10)
    await second.clear(REPO, 11)

    const third = createStackApprovals(platform)
    await third.ready
    expect(third.get(REPO, 11)).toBeUndefined()
  })

  it('prunes a ticket that is no longer listed', async () => {
    const approvals = createStackApprovals(createFakePlatform())
    await approvals.approve(REPO, 11, 10)
    await approvals.approve(REPO, 12, 10)
    await approvals.prune(REPO, new Set([12]))
    expect([approvals.get(REPO, 11), approvals.get(REPO, 12)]).toEqual([undefined, 10])
  })

  it('starts empty when the file is malformed and replaces it on the next approval', async () => {
    const platform = createFakePlatform()
    await platform.fs.writeText(pathOf(platform), '{ not json')
    const approvals = createStackApprovals(platform)
    await approvals.ready
    expect(approvals.get(REPO, 11)).toBeUndefined()

    await approvals.approve(REPO, 11, 10)
    const stored = await platform.fs.readJson<{ version: number }>(pathOf(platform))
    expect(stored.ok && stored.value.version).toBe(1)
  })

  it('never writes a file it could not read for an I/O reason', async () => {
    const platform = createFakePlatform()
    const failing: FakePlatform = { ...platform, fs: { ...platform.fs, readJson: (path) => (path.endsWith(STACK_APPROVALS_FILE) ? Promise.resolve({ ok: false as const, kind: 'permission-denied' as const, message: 'EACCES' }) : platform.fs.readJson(path)) } }
    await createStackApprovals(failing).approve(REPO, 11, 10)
    expect(await platform.fs.exists(pathOf(platform))).toBe(false)
  })
})
