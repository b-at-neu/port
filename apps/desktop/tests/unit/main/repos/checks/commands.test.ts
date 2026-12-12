import { describe, expect, it } from 'vitest'
import { checksLines } from '@/main/github/writes/config-pr'
import { checkCommandsOf } from '@/main/repos/checks/commands'
import type { ConfigChecksReport } from '@/types/config-checks'

describe('checkCommandsOf', () => {
  it.each<[string, string, unknown]>([
    ['valid commands', JSON.stringify({ commands: { bootstrap: ['pnpm install'], checks: [{ run: 'pnpm lint', fix: 'pnpm lint --fix' }] } }), { ok: true, bootstrap: ['pnpm install'], checks: [{ run: 'pnpm lint', fix: 'pnpm lint --fix' }] }],
    ['no commands', '{}', { ok: true, bootstrap: [], checks: [] }],
    ['invalid JSON', '{', { ok: false }],
    ['a bad shape', JSON.stringify({ commands: { checks: ['pnpm lint'] } }), { ok: false }],
  ])('%s', (_name, text, expected) => {
    expect(checkCommandsOf(text)).toMatchObject(expected as object)
  })
})

describe('checksLines', () => {
  it.each<[string, ConfigChecksReport, number, string[]]>([
    ['none', { kind: 'none' }, 0, []],
    ['passed', { kind: 'passed' }, 1, []],
    ['skipped', { kind: 'skipped', reason: '`pnpm install` failed' }, 1, ['`pnpm install` failed']],
    ['failing', { kind: 'failing', checks: [{ run: 'pnpm lint', outcome: 'failed' }, { run: 'pnpm typecheck', outcome: 'timed-out' }, { run: 'pnpm test', outcome: 'not-run' }] }, 1, ['`pnpm lint`', '`pnpm typecheck` (timed out)', '`pnpm test` (not run']],
  ])('%s', (_name, report, count, mentions) => {
    const lines = checksLines(report, 'dev')
    expect(lines).toHaveLength(count)
    for (const mention of mentions) expect(lines.join('\n')).toContain(mention)
  })
})
