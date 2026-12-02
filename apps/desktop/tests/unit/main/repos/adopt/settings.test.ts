import { describe, expect, it } from 'vitest'
import { buildSettings } from '@/main/repos/adopt/settings'
import type { AdoptForm } from '@/utils/adoption'

const form: AdoptForm = {
  repo: 'acme/widgets',
  tracker: 'github',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  packageManager: 'pnpm',
  bootstrap: [],
  checks: [],
  modules: { approvalGate: true, release: true, scope: true },
}

function build(existing: string | null, overrides: Partial<AdoptForm> = {}) {
  const built = buildSettings({ existing, form: { ...form, ...overrides } })
  if (!built.ok) throw new Error(built.reason)
  return built
}

describe('buildSettings', () => {
  it('creates the file and counts the rules', () => {
    const built = build(null)
    const parsed = JSON.parse(built.content) as { permissions: { allow: string[]; deny: string[] } }
    expect(built).toMatchObject({ change: 'create', kept: 0, added: parsed.permissions.allow.length + parsed.permissions.deny.length })
    expect(built.summary).toBe(`Create \`.claude/settings.json\` with ${built.added} port permission rules`)
    expect(parsed.permissions.allow).toContain('Bash(node scripts/port-tracker.mjs *)')
    expect(parsed.permissions.deny).toContain('Bash(git push origin main)')
  })

  it('keeps the repository’s rules and other keys, in order', () => {
    const existing = JSON.stringify({ enabledPlugins: { a: true }, permissions: { allow: ['Bash(make *)', 'Bash(gh *)'], deny: ['Bash(rm *)'] }, hooks: { x: [] } })
    const built = build(existing)
    const parsed = JSON.parse(built.content) as { permissions: { allow: string[]; deny: string[] } } & Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['enabledPlugins', 'permissions', 'hooks'])
    expect(parsed.permissions.allow.slice(0, 2)).toEqual(['Bash(make *)', 'Bash(gh *)'])
    expect(parsed.permissions.deny[0]).toBe('Bash(rm *)')
    expect(built).toMatchObject({ change: 'edit', kept: 3 })
    expect(built.summary).toBe(`Add ${built.added} port permission rules to \`.claude/settings.json\` and keep your 3`)
  })

  it('leaves a settings file that already has everything byte-identical', () => {
    const existing = `${JSON.stringify(JSON.parse(build(null).content))}\n`
    const built = build(existing)
    expect(built).toMatchObject({ change: 'none', added: 0, content: existing, summary: '`.claude/settings.json` already has every port permission rule' })
  })

  it('removes retired rules and counts them, keeping the rest', () => {
    const existing = JSON.stringify({ permissions: { allow: ['Bash(make *)', 'Bash(node scripts/old.mjs *)'], deny: [] } })
    const built = buildSettings({ existing, form, retired: ['Bash(node scripts/old.mjs *)'] })
    if (!built.ok) throw new Error(built.reason)
    const allow = (JSON.parse(built.content) as { permissions: { allow: string[] } }).permissions.allow
    expect(allow).toContain('Bash(make *)')
    expect(allow).not.toContain('Bash(node scripts/old.mjs *)')
    expect(built).toMatchObject({ change: 'edit', removed: 1, kept: 1 })
  })

  it('edits a file that only needs rules removed', () => {
    const complete = JSON.parse(build(null).content) as { permissions: { allow: string[]; deny: string[] } }
    const existing = JSON.stringify({ permissions: { allow: [...complete.permissions.allow, 'Bash(node scripts/old.mjs *)'], deny: complete.permissions.deny } })
    expect(buildSettings({ existing, form, retired: ['Bash(node scripts/old.mjs *)'] })).toMatchObject({ ok: true, change: 'edit', added: 0, removed: 1 })
  })

  it('reports no removals without retired rules', () => {
    expect(build(null)).toMatchObject({ removed: 0 })
  })

  it.each([
    ['single branch', { production: null }, 'git push origin main'],
    ['no package manager', { packageManager: null }, 'pnpm *'],
  ] as const)('drops the unfillable rules for %s', (_name, overrides, absent) => {
    const content = build(null, overrides).content
    expect(content).not.toContain('{{')
    expect(content).not.toContain(absent)
  })

  it.each([
    ['invalid JSON', '{'],
    ['a non-object root', '[]'],
    ['a string allow', '{"permissions":{"allow":"x"}}'],
    ['a non-object permissions', '{"permissions":[]}'],
    ['a non-string deny entry', '{"permissions":{"deny":[1]}}'],
  ])('refuses %s', (_name, existing) => {
    expect(buildSettings({ existing, form })).toMatchObject({ ok: false })
  })
})
