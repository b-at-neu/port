import { describe, expect, it } from 'vitest'
import { artifactArgv, artifactResult, artifactTool } from '@/main/sessions/hosting/artifact-tool'
import { pathOps } from '@/main/platform/paths'
import type { CommandResult } from '@/types/platform'

const SCRIPT = '/app/bin/artifacts.mjs'
const CWD = '/work/wt'

describe('artifactArgv', () => {
  it.each([
    [{ kind: 'commit', file: '.temp/c.txt' }, [SCRIPT, 'check', 'commit', '.temp/c.txt']],
    [{ kind: 'commit', file: '.temp/c.txt', issue: '#9' }, [SCRIPT, 'check', 'commit', '.temp/c.txt', '--issue', '#9']],
    [{ kind: 'review', file: 'r.json', issue: '#9', cycle: 2 }, [SCRIPT, 'check', 'review', 'r.json', '--issue', '#9', '--cycle', '2']],
    [{ kind: 'screenshots', file: 's.json', issue: '9', out: 's.md' }, [SCRIPT, 'screenshots', 's.json', '--issue', '9', '--out', 's.md']],
  ])('maps %j', (input, argv) => {
    expect(artifactArgv(SCRIPT, input)).toEqual({ ok: true, argv })
  })

  it.each([
    [{ kind: 'screenshots', file: 's.json', out: 's.md' }, 'issue'],
    [{ kind: 'screenshots', file: 's.json', issue: '9' }, 'out'],
  ])('rejects %j naming %s', (input, field) => {
    const result = artifactArgv(SCRIPT, input)
    expect(result.ok === false && result.message).toContain(field)
  })
})

describe('artifactResult', () => {
  it.each<[CommandResult, boolean, string]>([
    [{ ok: true, stdout: 'ok', stderr: '' }, false, 'ok'],
    [{ ok: false, kind: 'nonzero', code: 1, stdout: 'FAIL x\n', stderr: 'expected: y\n' }, true, 'FAIL x\nexpected: y'],
    [{ ok: false, kind: 'not-found', command: 'node', searched: [] }, true, 'node is not on PATH'],
    [{ ok: false, kind: 'timeout', timeoutMs: 5, stderr: '' }, true, 'the check timed out after 5 ms'],
  ])('maps %j', (result, isError, text) => {
    const mapped = artifactResult(result)
    expect(mapped.content).toEqual([{ type: 'text', text }])
    expect(mapped.isError === true).toBe(isError)
  })
})

describe('artifactTool', () => {
  function toolWith(calls: string[][]) {
    return artifactTool({
      cwd: CWD,
      script: SCRIPT,
      pathOps,
      run: (_command, args) => {
        calls.push([...args])
        return Promise.resolve({ ok: true, stdout: 'ok', stderr: '' })
      },
    })
  }

  it('runs the script for a file inside the worktree', async () => {
    const calls: string[][] = []
    const result = await toolWith(calls)({ kind: 'commit', file: '.temp/c.txt' })
    expect(result.isError).toBeUndefined()
    expect(calls).toEqual([[SCRIPT, 'check', 'commit', '.temp/c.txt']])
  })

  it.each([
    [{ kind: 'commit', file: '../x' }],
    [{ kind: 'commit', file: '/etc/passwd' }],
    [{ kind: 'screenshots', file: 's.json', issue: '9', out: '../../out.md' }],
  ])('refuses %j without running anything', async (input) => {
    const calls: string[][] = []
    const result = await toolWith(calls)(input)
    expect(result).toEqual({ content: [{ type: 'text', text: 'file must be inside this worktree' }], isError: true })
    expect(calls).toEqual([])
  })
})
