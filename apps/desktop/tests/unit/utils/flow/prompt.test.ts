import { describe, expect, it } from 'vitest'
import { composeFlowPromptRecord, flowPromptOf, parseFlowPrompt, withSavedPrompt } from '@/utils/flow/prompt'
import { composeStageSystemPrompt, parseStagePrompt } from '@/utils/stage/prompt'
import type { FlowLaunch } from '@/types/flow'

function launch(showsPrompt: boolean): FlowLaunch {
  return {
    tag: { name: 'release-notes', label: 'Release notes', subject: 'v1' },
    agent: 'release-notes',
    definition: { prompt: 'Be brief.' } as FlowLaunch['definition'],
    writePaths: [],
    tools: [],
    ...(showsPrompt ? { showsPrompt: true as const } : {}),
  }
}

describe('flow prompt record', () => {
  it('round-trips the label, message and instructions', () => {
    const text = withSavedPrompt('Draft it.', composeFlowPromptRecord('Release notes', 'Line one\nLine two'))
    expect(parseFlowPrompt(text)).toEqual({ label: 'Release notes', message: 'Draft it.', instructions: 'Line one\nLine two' })
  })

  it('gives null for plain text', () => {
    expect(parseFlowPrompt('Draft it.')).toBeNull()
  })

  it('reads an unclosed record to the end', () => {
    expect(parseFlowPrompt('Draft it.\n\n<port-flow-instructions label="X">\nbody\nmore')?.instructions).toBe('body\nmore')
  })

  it('keeps a label with a quote parseable', () => {
    expect(parseFlowPrompt(withSavedPrompt('m', composeFlowPromptRecord('A "b"', 'x')))?.label).toBe("A 'b'")
  })

  it('still lets a stage-shaped saved prompt reach the stage parser', () => {
    const saved = composeStageSystemPrompt({ context: [['stage', 'plan']], instructions: 'Do it.', source: 'plan.md' })
    expect(parseStagePrompt(withSavedPrompt('Plan stage for issue #1.', saved))?.instructions).toBe('Do it.')
  })

  it.each([
    ['a flow without showsPrompt', launch(false), { kind: 'fresh' as const }, false],
    ['a resumed session', launch(true), { kind: 'resume' as const, sessionId: 's' }, false],
    ['a fresh opted-in flow', launch(true), { kind: 'fresh' as const }, true],
  ])('flowPromptOf for %s', (_name, flow, mode, saved) => {
    expect(flowPromptOf(flow, mode) !== null).toBe(saved)
  })
})
