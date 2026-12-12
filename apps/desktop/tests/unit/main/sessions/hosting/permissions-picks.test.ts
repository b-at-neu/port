import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { flowToolName } from '@/main/sessions/hosting/flow-policy'
import { createPermissionBroker } from '@/main/sessions/hosting/permissions'

const finding = (id: string) => ({ id, title: `Title ${id}`, rule: 'Rule', paths: ['src/a.ts'], body: 'Body' })
const WRAP_UP = { summary: 's', pr: null, findings: [finding('a'), finding('b')] }
const PLUGINS = { plugins: [{ id: 'ts-lsp@official', why: 'types', surface: 'lsp', tier: 'marketplace', declareHere: true, alwaysOnTokens: 10, source: null, provenance: null }] }

function open(toolName: string, input: Readonly<Record<string, unknown>>) {
  const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined })
  const result = broker.canUseTool(toolName, input, { signal: new AbortController().signal, toolUseID: 'use-1', requestId: 'req-1' }) as Promise<PermissionResult>
  const permissionId = broker.pending()[0]?.permissionId ?? ''
  return { broker, result, permissionId }
}

describe('answerPicks', () => {
  const wrapUp = flowToolName('wrap_up')

  it('settles the tool with the picked ids merged into its input', async () => {
    const { broker, result, permissionId } = open(wrapUp, WRAP_UP)
    expect(broker.answerPicks(permissionId, ['b'])).toEqual({ ok: true })
    expect(await result).toMatchObject({ behavior: 'allow', updatedInput: { ...WRAP_UP, picked: ['b'] } })
    expect(broker.pending()).toEqual([])
  })

  it.each<[string, readonly string[]]>([
    ['an id the agent never proposed', ['zzz']],
    ['the same id twice', ['a', 'a']],
  ])('rejects %s and keeps the interaction open', (_name, picked) => {
    const { broker, permissionId } = open(wrapUp, WRAP_UP)
    expect(broker.answerPicks(permissionId, picked)).toEqual({ ok: false, kind: 'picks-mismatch' })
    expect(broker.pending()).toHaveLength(1)
  })

  it('refuses an interaction that is not a wrap-up', () => {
    const { broker, permissionId } = open(flowToolName('recommend_plugins'), PLUGINS)
    expect(broker.answerPicks(permissionId, [])).toEqual({ ok: false, kind: 'not-a-wrap-up' })
  })

  it('refuses an unknown permission', () => {
    const { broker } = open(wrapUp, WRAP_UP)
    expect(broker.answerPicks('missing', [])).toEqual({ ok: false, kind: 'unknown-permission' })
  })
})

describe('allow-once', () => {
  it('is refused for a wrap-up, which only answerPicks may settle', () => {
    const { broker, permissionId } = open(flowToolName('wrap_up'), WRAP_UP)
    expect(broker.answer(permissionId, 'allow-once', null)).toEqual({ ok: false, kind: 'interaction-prompt' })
  })

  it('is accepted for an approval interaction', async () => {
    const { broker, result, permissionId } = open(flowToolName('recommend_plugins'), PLUGINS)
    expect(broker.answer(permissionId, 'allow-once', null)).toEqual({ ok: true })
    expect(await result).toMatchObject({ behavior: 'allow' })
  })
})
