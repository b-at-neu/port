import { describe, expect, it } from 'vitest'
import type { ToolCallEntry } from '@/utils/sessions/transcript'
import { checkRowsOf, checksCountOf, checksStateOf, matchesCheck } from '@/renderer/session/pane/checks-model'
import type { CheckRow } from '@/renderer/session/pane/checks-model'

const RUN = 'node scripts/checks.ts'
const LINT = 'pnpm lint'

interface CallOptions {
  readonly uuid?: string
  readonly at?: number
  readonly exitCode?: number | null
  readonly output?: string
  readonly isError?: boolean
  readonly interrupted?: boolean
  readonly seconds?: number | null
  readonly parent?: string
  readonly running?: boolean
}

function call(command: string, options: CallOptions = {}): ToolCallEntry {
  const start = new Date(Date.UTC(2026, 0, 1, 0, 0, options.at ?? 0))
  const seconds = options.seconds === undefined ? 5 : options.seconds
  const exitCode = options.exitCode === undefined ? 0 : options.exitCode
  return {
    type: 'tool-call',
    uuid: options.uuid ?? `call-${String(options.at ?? 0)}`,
    timestamp: start.toISOString(),
    name: 'Bash',
    headline: command,
    input: { text: '', omittedChars: 0 },
    result:
      options.running === true
        ? null
        : { isError: options.isError ?? (exitCode !== 0 && exitCode !== null), payload: { text: options.output ?? '', omittedChars: 0 }, ...(seconds === null ? {} : { at: new Date(start.getTime() + seconds * 1000).toISOString() }) },
    diff: null,
    detail: { kind: 'bash', command, exitCode, interrupted: options.interrupted ?? false },
    ...(options.parent === undefined ? {} : { parentToolUseId: options.parent }),
  }
}

describe('matchesCheck', () => {
  it.each([
    [RUN, true],
    [`  ${RUN}  `, true],
    [`${RUN} --fix`, true],
    ['node scripts/checks.tsx', false],
    [`cd x && ${RUN}`, false],
  ])('%s -> %s', (command, expected) => {
    expect(matchesCheck(command, RUN)).toBe(expected)
  })
})

describe('checkRowsOf', () => {
  it('returns one not-run row per check in config order when nothing ran', () => {
    const rows = checkRowsOf([RUN, LINT], [])
    expect(rows.map((row) => [row.run, row.status])).toEqual([
      [RUN, 'not-run'],
      [LINT, 'not-run'],
    ])
  })

  it('ignores a subagent run', () => {
    expect(checkRowsOf([RUN], [call(RUN, { parent: 'task-1' })])[0]?.status).toBe('not-run')
  })

  it.each([
    ['failed then passed', [call(RUN, { at: 1, exitCode: 1 }), call(RUN, { at: 2 })], 'passed'],
    ['passed then failed', [call(RUN, { at: 1 }), call(RUN, { at: 2, exitCode: 1 })], 'failed'],
    ['running', [call(RUN, { at: 1, running: true })], 'running'],
    ['interrupted', [call(RUN, { at: 1, exitCode: null, interrupted: true })], 'failed'],
    ['FAIL line on a zero exit', [call(RUN, { at: 1, output: 'FAIL  a.ts  broken' })], 'failed'],
  ] as const)('%s reads %s', (_name, entries, expected) => {
    expect(checkRowsOf([RUN], entries)[0]?.status).toBe(expected)
  })

  it('extracts FAIL lines as the error, without the FAIL prefix', () => {
    const row = checkRowsOf([RUN], [call(RUN, { exitCode: 1, output: 'ok    one\nFAIL  two  broke\nFAIL  three  broke' })])[0]
    expect(row?.error).toBe('two  broke\nthree  broke')
  })

  it('falls back to the output tail without the Exit code line', () => {
    const output = ['Exit code 1', ...Array.from({ length: 20 }, (_, i) => `line ${String(i)}`)].join('\n')
    const lines = checkRowsOf([RUN], [call(RUN, { exitCode: 1, output })])[0]?.error?.split('\n')
    expect(lines).toHaveLength(12)
    expect(lines?.[11]).toBe('line 19')
  })

  it('says interrupted when interrupted with no output', () => {
    expect(checkRowsOf([RUN], [call(RUN, { exitCode: null, interrupted: true })])[0]?.error).not.toBe('')
  })

  it('reads the duration from the result time, and null without it', () => {
    expect(checkRowsOf([RUN], [call(RUN, { seconds: 14 })])[0]?.durationMs).toBe(14_000)
    expect(checkRowsOf([RUN], [call(RUN, { seconds: null })])[0]?.durationMs).toBeNull()
  })
})

function row(status: CheckRow['status']): CheckRow {
  return { run: status, status, ranAt: null, durationMs: null, error: null, entryUuid: null }
}

describe('checksCountOf', () => {
  it.each([
    [[], null],
    [[row('not-run')], null],
    [[row('passed'), row('not-run')], { text: '1/2', tone: 'default' }],
    [[row('passed'), row('failed')], { text: '1/2', tone: 'danger' }],
  ] as const)('%j', (rows, expected) => {
    expect(checksCountOf(rows)).toEqual(expected)
  })
})

describe('checksStateOf', () => {
  it.each([
    [null, [RUN], [row('passed')], 'no-repo'],
    ['r', [], [], 'none-configured'],
    ['r', [RUN], [row('not-run')], 'never-ran'],
    ['r', [RUN], [row('failed')], 'rows'],
  ] as const)('%s %j -> %s', (repoId, checks, rows, expected) => {
    expect(checksStateOf(repoId, checks, rows)).toBe(expected)
  })
})
