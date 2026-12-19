import { join, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { flowPolicy, hiddenFlowTools } from '@/main/sessions/hosting/flow-policy'
import { pathOps } from '@/main/platform/paths'

const root = resolve('work', 'wt')
const outside = resolve('elsewhere')
const policy = flowPolicy({ cwd: root, writePaths: ['docs/**', 'notes/*.md'], toolNames: ['save', 'propose'], pauseToolNames: ['propose'], pathOps })
const readOnly = flowPolicy({ cwd: root, writePaths: [], toolNames: [], pauseToolNames: [], pathOps })
const hinted = flowPolicy({ cwd: root, writePaths: [], fenceHint: 'Write through review.', toolNames: [], pauseToolNames: [], pathOps })

describe('hiddenFlowTools', () => {
  const agent = { description: 'd', prompt: 'p' }
  const params = { toolNames: ['save', 'propose'], builtInTools: ['WebSearch'] }
  const all = ['Read', 'Bash', 'ToolSearch', 'WebSearch', 'mcp__port_flow__save', 'mcp__port_flow__propose']

  it.each([
    ['no tools list', agent, []],
    ['the old analyze list', { ...agent, tools: ['Read', 'Grep', 'Glob', 'AskUserQuestion', 'WebSearch'] }, ['Bash', 'ToolSearch', 'mcp__port_flow__save', 'mcp__port_flow__propose']],
    ['a complete list', { ...agent, tools: all }, []],
    ['a disallowed tool', { ...agent, disallowedTools: ['Bash'] }, ['Bash']],
    ['a missing built-in tool', { ...agent, tools: all.filter((name) => name !== 'WebSearch') }, ['WebSearch']],
  ])('reports %s', (_name, definition, expected) => {
    expect(hiddenFlowTools(definition, params)).toEqual(expected)
  })
})

describe('flowPolicy', () => {
  it.each([
    ['a read', 'Read', {}, { kind: 'allow' }],
    ['a search', 'Grep', {}, { kind: 'allow' }],
    ['a declared flow tool', 'mcp__port_flow__save', {}, { kind: 'allow' }],
    ['a paused flow tool', 'mcp__port_flow__propose', {}, { kind: 'ask', protectedPath: null }],
    ['a tool search', 'ToolSearch', {}, { kind: 'allow' }],
    ['a read-only shell search', 'Bash', { command: 'grep -rn foo apps/' }, { kind: 'allow' }],
    ['a question', 'AskUserQuestion', {}, { kind: 'ask', protectedPath: null }],
    ['a plan approval', 'ExitPlanMode', {}, { kind: 'ask', protectedPath: null }],
    ['an edit under a write glob', 'Write', { file_path: join(root, 'docs', 'a', 'b.md') }, { kind: 'allow' }],
    ['a relative edit under a write glob', 'Edit', { file_path: 'notes/x.md' }, { kind: 'allow' }],
    ['a notebook edit under a write glob', 'NotebookEdit', { notebook_path: 'docs/n.ipynb' }, { kind: 'allow' }],
  ])('allows or pauses %s', (_name, tool, input, expected) => {
    expect(policy(tool, input)).toEqual(expected)
  })

  it.each([
    ['Bash', {}],
    ['Bash', { command: 'rm x' }],
    ['WebFetch', {}],
    ['mcp__port_flow__undeclared', {}],
    ['mcp__other__save', {}],
    ['Write', { file_path: join(root, 'src', 'a.ts') }],
    ['Write', { file_path: 'notes/deep/x.md' }],
    ['Write', { file_path: join(outside, 'docs', 'a.md') }],
    ['Write', { file_path: `${root}${sep}..${sep}outside${sep}docs${sep}a.md` }],
    ['Write', {}],
    ['Edit', { file_path: 7 }],
  ])('denies %s %j', (tool, input) => {
    expect(policy(tool, input)).toMatchObject({ kind: 'deny' })
  })

  it('names the write paths in an edit denial', () => {
    expect(policy('Write', { file_path: 'src/a.ts' })).toEqual({ kind: 'deny', message: 'This flow can only edit docs/**, notes/*.md.' })
  })

  it('denies every edit when the flow declares no write paths', () => {
    expect(readOnly('Write', { file_path: 'docs/a.md' })).toMatchObject({ kind: 'deny' })
  })

  it('appends the fence hint to a no-edit denial', () => {
    expect(hinted('Edit', { file_path: 'README.md' })).toEqual({ kind: 'deny', message: "This flow can't edit files. Write through review." })
  })
})
