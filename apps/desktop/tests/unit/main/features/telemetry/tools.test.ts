import { describe, expect, it } from 'vitest'
import { probeTools } from '@/main/features/telemetry/tools'
import type { CommandResult } from '@/types/platform'
import { fakeRun } from '../../../../support/fake-platform'

const ok = (stdout: string): CommandResult => ({ ok: true, stdout, stderr: '' })
const missing = (command: string): CommandResult => ({ ok: false, kind: 'not-found', command, searched: [] })

function scripted(outputs: Readonly<Record<string, string>>) {
  const calls: string[] = []
  const run = fakeRun((command, args) => {
    calls.push(`${command} ${args.join(' ')}`)
    return Promise.resolve(ok(outputs[command + (args[0] === 'plugin' ? ' plugin' : '')] ?? ''))
  })
  return { run, calls }
}

describe('probeTools', () => {
  it('reads all four versions when every tool is present', async () => {
    const { run } = scripted({
      claude: '2.1.335 (Claude Code)',
      gh: 'gh version 2.63.0 (2024-11-27)',
      git: 'git version 2.47.1.windows.1',
      'claude plugin': JSON.stringify([{ id: 'port@port', version: '2.0.0' }]),
    })
    const probe = await probeTools({ run }, true)
    expect(probe.versions).toEqual({ claude_version: '2.1.335', gh_version: '2.63.0', git_version: '2.47.1', plugin_version: '2.0.0' })
    expect(probe.git.ok).toBe(true)
  })

  it('reports every version null when no tool is installed', async () => {
    const run = fakeRun((command) => Promise.resolve(missing(command)))
    const probe = await probeTools({ run }, true)
    expect(probe.versions).toEqual({ claude_version: null, gh_version: null, git_version: null, plugin_version: null })
    expect(probe.git).toMatchObject({ ok: false, kind: 'not-found' })
  })

  it('reports null for garbage output and for a probe that rejects', async () => {
    const garbage = scripted({ claude: 'garbage', gh: 'garbage', git: 'garbage', 'claude plugin': 'garbage' })
    expect((await probeTools({ run: garbage.run }, true)).versions).toEqual({ claude_version: null, gh_version: null, git_version: null, plugin_version: null })
    const throwing = fakeRun((command) => (command === 'git' ? Promise.resolve(ok('git version 2.1.0')) : Promise.reject(new Error('boom'))))
    expect((await probeTools({ run: throwing }, true)).versions).toEqual({ claude_version: null, gh_version: null, git_version: '2.1.0', plugin_version: null })
  })

  it('runs only git when telemetry is off', async () => {
    const { run, calls } = scripted({ git: 'git version 2.47.1' })
    const probe = await probeTools({ run }, false)
    expect(calls).toEqual(['git --version'])
    expect(probe.versions).toEqual({ claude_version: null, gh_version: null, git_version: null, plugin_version: null })
    expect(probe.git.ok).toBe(true)
  })
})
