import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { CommandResult } from '@/types/platform'
import { inspectRepository } from '@/main/repos/inspect'

const ROOT = '/work/demo'

function ctxWith(config: unknown): Pick<Platform, 'git' | 'fs'> {
  const git = (args: readonly string[]): Promise<CommandResult> => {
    if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
      return Promise.resolve({ ok: true, stdout: `${ROOT}\n`, stderr: '' })
    }
    if (args[0] === 'rev-parse') return Promise.resolve({ ok: true, stdout: 'abc\n', stderr: '' })
    if (args[0] === 'show' && args[1] === 'refs/remotes/origin/HEAD:.claude/port.config.json') {
      return Promise.resolve({ ok: true, stdout: JSON.stringify(config), stderr: '' })
    }
    return Promise.resolve({ ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'path does not exist' })
  }
  const fs = { stat: () => Promise.resolve({ ok: true, value: { kind: 'directory' } }) }
  return { git, fs } as unknown as Pick<Platform, 'git' | 'fs'>
}

describe('inspectRepository — concurrency.stacking', () => {
  it('resolves to true when the config has no stacking key', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { concurrency: { stacking: true } } })
  })

  it('resolves a non-boolean stacking to true and reports the violation', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', concurrency: { stacking: 'yes' } }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { concurrency: { stacking: true } } })
    const violations = entry.diagnostics.filter((d) => d.kind === 'schema-violations')
    expect(violations).toHaveLength(1)
  })
})
