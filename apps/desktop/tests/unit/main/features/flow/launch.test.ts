import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FLOW_DEFINITIONS } from '@/main/features/flow/definitions'
import { buildFlowLaunch } from '@/main/features/flow/launch'
import { pathOps } from '@/main/platform/paths'
import { flowPolicy, flowToolName } from '@/main/sessions/hosting/flow-policy'
import type { FlowTag } from '@/types/flow'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const STAGE_PROMPTS = resolve(__dirname, '../../../../../stage-prompts')
const TAG = { kind: 'test' } as unknown as FlowTag

function context(promptOf: (file: string, text: string) => string = (_file, text) => text) {
  const base = createTestContext({ repositories: [readyEntry()] })
  const readText = async (file: string) => {
    try {
      return { ok: true as const, value: promptOf(file, await readFile(file, 'utf8')) }
    } catch (error) {
      return { ok: false as const, message: String(error) }
    }
  }
  return { ...base, stagePrompts: STAGE_PROMPTS, fs: { ...base.fs, readText } } as typeof base
}

describe('buildFlowLaunch', () => {
  it.each(Object.values(FLOW_DEFINITIONS))('starts the $name flow with its declared tools allowed and its pauses asked', async (definition) => {
    const ctx = context()
    const run = { entry: readyEntry(), cwd: '/work/repo' }
    const result = await buildFlowLaunch(ctx, definition, TAG, run)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const toolNames = result.launch.tools.map((tool) => tool.name)
    const pauseToolNames = result.launch.tools.filter((tool) => tool.pause === true).map((tool) => tool.name)
    const decide = flowPolicy({ cwd: run.cwd, writePaths: result.launch.writePaths, toolNames, builtInTools: result.launch.builtInTools, pauseToolNames, pathOps })
    expect(decide('ToolSearch', {})).toEqual({ kind: 'allow' })
    expect(decide('Read', {})).toEqual({ kind: 'allow' })
    expect(decide('Bash', { command: 'git log --oneline -5' })).toEqual({ kind: 'allow' })
    for (const builtIn of result.launch.builtInTools ?? []) expect(decide(builtIn, {})).toEqual({ kind: 'allow' })
    for (const name of toolNames) {
      expect(decide(flowToolName(name), {}).kind).toBe(pauseToolNames.includes(name) ? 'ask' : 'allow')
    }
  })

  it('refuses to start a flow whose prompt hides a declared tool', async () => {
    const ctx = context((file, text) => (file.endsWith('scope.md') ? text.replace('---\n', '---\ntools: Read\n') : text))
    const result = await buildFlowLaunch(ctx, FLOW_DEFINITIONS['scope']!, TAG, { entry: readyEntry(), cwd: '/work/repo' })
    expect(result).toMatchObject({ ok: false })
    expect(result.ok ? '' : result.message).toMatch(/^The Scope flow can't start: its prompt hides Bash, ToolSearch/)
  })
})
