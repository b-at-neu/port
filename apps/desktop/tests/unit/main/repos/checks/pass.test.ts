import { describe, expect, it } from 'vitest'
import { runConfigChecks, type ConfigChecksParams } from '@/main/repos/checks/pass'
import type { CommandResult } from '@/types/platform'
import { createFakeClock, createFakeFs } from '../../../../support/fake-platform'

const ok: CommandResult = { ok: true, stdout: '', stderr: '' }
const red: CommandResult = { ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: '' }
const timeout: CommandResult = { ok: false, kind: 'timeout', timeoutMs: 1, stderr: '' }

const configOf = (commands: unknown): string => JSON.stringify({ commands })
const CHECK = { run: 'pnpm lint', fix: 'pnpm lint:fix' }
const FILES = [{ path: 'a.json', content: 'planned' }]

function world(options: { config?: string; failGit?: string; shell?: (command: string, cwd: string) => CommandResult | Promise<CommandResult>; diff?: string[] } = {}) {
  const fs = createFakeFs()
  const clock = createFakeClock()
  const gitCalls: string[][] = []
  const shellCalls: string[] = []
  const ctx = {
    fs,
    clock,
    paths: { userData: '/u', temp: '/t', logs: '/l' },
    git: (args: readonly string[]): Promise<CommandResult> => {
      gitCalls.push([...args])
      if (args[0] === options.failGit) return Promise.resolve(red)
      return Promise.resolve(args[0] === 'diff' ? { ok: true as const, stdout: (options.diff ?? []).map((path) => `${path}\0`).join(''), stderr: '' } : ok)
    },
    shell: async (command: string, run: { cwd: string }): Promise<CommandResult> => {
      shellCalls.push(command)
      return options.shell === undefined ? ok : options.shell(command, run.cwd)
    },
  }
  const params = (config: string = options.config ?? configOf({ bootstrap: ['pnpm install'], checks: [CHECK] })): ConfigChecksParams => ({ root: '/repo', integration: 'dev', headOid: 'oid', configText: config, files: FILES })
  return { ctx, params, gitCalls, shellCalls, clock, fs }
}

const removed = (gitCalls: string[][]): boolean => gitCalls.some((args) => args[0] === 'worktree' && args[1] === 'remove')

describe('runConfigChecks', () => {
  it('returns the fixed content of port files and restores the others', async () => {
    let fixed = false
    const w = world({
      diff: ['a.json', 'other.ts'],
      shell: async (command, cwd) => {
        if (command === 'pnpm lint:fix') {
          fixed = true
          await w.fs.writeText(`${cwd}/a.json`, 'formatted')
          return ok
        }
        return command === 'pnpm lint' && !fixed ? red : ok
      },
    })
    const outcome = await runConfigChecks(w.ctx, w.params())
    expect(outcome).toEqual({ files: [{ path: 'a.json', content: 'formatted' }], report: { kind: 'passed' } })
    expect(w.gitCalls.find((args) => args[0] === 'restore')?.slice(-1)).toEqual(['other.ts'])
    expect(removed(w.gitCalls)).toBe(true)
  })

  it('reports a check that stays red, keeping the planned files', async () => {
    const w = world({ shell: (command) => (command === 'pnpm lint' ? red : ok) })
    expect(await runConfigChecks(w.ctx, w.params())).toEqual({ files: FILES, report: { kind: 'failing', checks: [{ run: 'pnpm lint', outcome: 'failed' }] } })
  })

  it('reports a check with no fix as failing without running a fix', async () => {
    const w = world({ config: configOf({ checks: [{ run: 'pnpm lint', fix: null }] }), shell: () => red })
    expect(await runConfigChecks(w.ctx, w.params())).toMatchObject({ report: { kind: 'failing' } })
    expect(w.shellCalls).toEqual(['pnpm lint'])
  })

  it('touches nothing when no checks are configured', async () => {
    const w = world({ config: configOf({ bootstrap: ['pnpm install'] }) })
    expect(await runConfigChecks(w.ctx, w.params())).toEqual({ files: FILES, report: { kind: 'none' } })
    expect(w.gitCalls).toEqual([])
  })

  it('skips with the planned files when the worktree cannot be added', async () => {
    const w = world({ failGit: 'worktree' })
    expect(await runConfigChecks(w.ctx, w.params())).toMatchObject({ files: FILES, report: { kind: 'skipped' } })
    expect(w.shellCalls).toEqual([])
  })

  it('skips on invalid commands', async () => {
    const w = world()
    expect(await runConfigChecks(w.ctx, w.params('{'))).toMatchObject({ files: FILES, report: { kind: 'skipped' } })
  })

  it('skips and cleans up when bootstrap times out', async () => {
    const w = world({ shell: () => timeout })
    const outcome = await runConfigChecks(w.ctx, w.params())
    expect(outcome).toMatchObject({ files: FILES, report: { kind: 'skipped' } })
    expect(w.shellCalls).toEqual(['pnpm install'])
    expect(removed(w.gitCalls)).toBe(true)
  })

  it('marks the remaining checks not-run once the pass deadline passes', async () => {
    const w = world({
      config: configOf({ checks: [{ run: 'first', fix: null }, { run: 'second', fix: null }] }),
      shell: (command) => {
        if (command === 'first') w.clock.advance(21 * 60_000)
        return ok
      },
    })
    expect(await runConfigChecks(w.ctx, w.params())).toMatchObject({ report: { kind: 'failing', checks: [{ run: 'second', outcome: 'not-run' }] } })
  })
})
