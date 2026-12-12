import { describe, expect, it } from 'vitest'
import type { PluginPick } from '@/types/analyze'
import { matchCatalog, withPlugin } from '@/utils/analyze/plugins'
import { pluginPick, wrapUpInput } from '@/utils/analyze/schemas'

const marketplacePick: PluginPick = { id: 'ts-lsp@official', why: 'types', surface: 'lsp', tier: 'marketplace', declareHere: true, alwaysOnTokens: 10, source: null, provenance: null }
const webPick: PluginPick = {
  ...marketplacePick,
  id: 'db@acme',
  tier: 'web',
  source: { source: 'github', repo: 'acme/db' },
  provenance: { repository: 'acme/db', owner: 'acme', maintained: 'recently' },
}

describe('matchCatalog', () => {
  const catalog = [
    { id: 'ts-lsp@official', description: 'TypeScript language server' },
    { id: 'pg@official', description: 'Postgres MCP' },
  ]
  it.each([
    [['typescript'], ['ts-lsp@official']],
    [['POSTGRES', 'nothing'], ['pg@official']],
    [['official'], ['ts-lsp@official', 'pg@official']],
    [['absent'], []],
  ])('terms %j match %j', (terms, ids) => {
    expect(matchCatalog(catalog, terms).map((plugin) => plugin.id)).toEqual(ids)
  })
})

describe('withPlugin', () => {
  it('creates the file when the repository has none', () => {
    const patched = withPlugin(null, marketplacePick)
    expect(patched).toMatchObject({ ok: true, changed: true })
    expect(JSON.parse(patched.ok ? patched.text : '{}')).toEqual({ enabledPlugins: { 'ts-lsp@official': true } })
  })

  it('keeps every other key and declares a web plugin marketplace', () => {
    const patched = withPlugin('{"permissions":{"allow":["Bash(ls)"]},"enabledPlugins":{"x@y":true}}', webPick)
    expect(JSON.parse(patched.ok ? patched.text : '{}')).toEqual({
      permissions: { allow: ['Bash(ls)'] },
      enabledPlugins: { 'x@y': true, 'db@acme': true },
      extraKnownMarketplaces: { acme: { source: { source: 'github', repo: 'acme/db' } } },
    })
  })

  it('reports no change when the plugin is already declared', () => {
    expect(withPlugin('{"enabledPlugins":{"ts-lsp@official":true}}', marketplacePick)).toMatchObject({ ok: true, changed: false })
  })

  it.each([['invalid JSON', '{'], ['a non-object', '[]']])('refuses %s', (_name, text) => {
    expect(withPlugin(text, marketplacePick)).toMatchObject({ ok: false })
  })
})

describe('the tool shapes', () => {
  it('requires a web pick to carry its source and provenance', () => {
    expect(pluginPick.safeParse({ ...webPick, source: null }).success).toBe(false)
    expect(pluginPick.safeParse(webPick).success).toBe(true)
  })

  it('rejects a plugin id with no marketplace', () => {
    expect(pluginPick.safeParse({ ...marketplacePick, id: 'ts-lsp' }).success).toBe(false)
  })

  it('rejects duplicate finding ids', () => {
    const finding = { id: 'a', title: 't', rule: 'r', paths: ['p'], body: 'b' }
    expect(wrapUpInput.safeParse({ summary: 's', pr: null, findings: [finding, finding] }).success).toBe(false)
  })
})
