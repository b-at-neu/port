import { describe, expect, it } from 'vitest'
import { ensurePortDir } from '@/main/repos/local/port-dir'
import { createFakeFs } from '../../../../support/fake-platform'

let next = 0
const freshRoot = (): string => `/repo-${next++}`

describe('ensurePortDir', () => {
  it('moves the ownership record and the denials log', async () => {
    const fs = createFakeFs()
    const root = freshRoot()
    await fs.writeText(`${root}/.agents/cockpit.json`, 'record')
    await fs.writeText(`${root}/.agents/denials.log`, 'log')
    await ensurePortDir({ fs }, root)
    expect(await fs.readText(`${root}/.port/cockpit.json`)).toMatchObject({ ok: true, value: 'record' })
    expect(await fs.readText(`${root}/.port/denials.log`)).toMatchObject({ ok: true, value: 'log' })
    expect(await fs.exists(`${root}/.agents`)).toBe(false)
  })

  it('keeps the old file when the destination already exists', async () => {
    const fs = createFakeFs()
    const root = freshRoot()
    await fs.writeText(`${root}/.agents/cockpit.json`, 'old')
    await fs.writeText(`${root}/.port/cockpit.json`, 'new')
    await ensurePortDir({ fs }, root)
    expect(await fs.readText(`${root}/.port/cockpit.json`)).toMatchObject({ value: 'new' })
    expect(await fs.readText(`${root}/.agents/cockpit.json`)).toMatchObject({ value: 'old' })
  })

  it('deletes the desktop event logs and keeps files it does not know', async () => {
    const fs = createFakeFs()
    const root = freshRoot()
    await fs.writeText(`${root}/.agents/desktop-events.jsonl`, 'x')
    await fs.writeText(`${root}/.agents/desktop-events.1.jsonl`, 'x')
    await fs.writeText(`${root}/.agents/notes.txt`, 'mine')
    await ensurePortDir({ fs }, root)
    expect(await fs.exists(`${root}/.agents/desktop-events.jsonl`)).toBe(false)
    expect(await fs.exists(`${root}/.agents/desktop-events.1.jsonl`)).toBe(false)
    expect(await fs.readText(`${root}/.agents/notes.txt`)).toMatchObject({ value: 'mine' })
  })

  it('does nothing when there is no old folder', async () => {
    const fs = createFakeFs()
    const root = freshRoot()
    await ensurePortDir({ fs }, root)
    expect(await fs.exists(`${root}/.port`)).toBe(false)
  })
})
