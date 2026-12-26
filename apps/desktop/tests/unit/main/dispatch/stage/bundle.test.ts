import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundledArtifactsScript, loadFlowDefinition, loadStageAgentDefinition } from '@/main/dispatch/stage/bundle'
import { STAGE_PIPELINE_SECTIONS, extractSection } from '@/main/dispatch/stage/instructions'
import { CHECK_ARTIFACT_TOOL } from '@/main/sessions/hosting/artifact-tool'
import { ASK_HUMAN_TOOL } from '@/main/sessions/hosting/ask-human-tool'
import { PRESENT_PLAN_TOOL } from '@/main/sessions/hosting/present-plan-tool'
import { HANDBACK_TOOL, REPORT_BLOCKED_TOOL } from '@/main/sessions/hosting/handback-tools'
import { readTextFile } from '@/main/platform/files'
import { HANDBACK_TOKENS } from '@/utils/stage/handback-tokens'

describe('loadStageAgentDefinition', () => {
  it("lists the check_artifact tool in the real review agent's tools", async () => {
    const root = join(import.meta.dirname, '../../../../../stage-prompts')
    const loaded = await loadStageAgentDefinition({ fs: { readText: readTextFile } } as never, { root, agent: 'review', prompt: 'p' })
    expect(loaded.ok && loaded.definition.tools).toContain(CHECK_ARTIFACT_TOOL)
  })
})

describe('the bundled stage prompts', () => {
  const root = join(import.meta.dirname, '../../../../../stage-prompts')
  const AGENT_MODES = { plan: ['plan'], impl: ['impl'], review: ['review'], revise: ['revise', 'refresh'] } as const

  it.each(Object.entries(AGENT_MODES))('%s-agent writes exactly its own hand-back tokens as tool calls and no text protocol', async (agent, modes) => {
    const text = await readFile(join(root, 'agents', `${agent}-agent.md`), 'utf8')
    const written = new Set([...text.matchAll(/token: "([a-z-]+)"/g)].map((match) => match[1]))
    // A written plan is handed off by present_plan, so the plan agent never writes `plan-written`.
    const expected = new Set(modes.flatMap((mode): readonly string[] => HANDBACK_TOKENS[mode]).filter((token) => token !== 'plan-written'))
    expect(written).toEqual(expected)
    expect(text).not.toMatch(/HANDBACK:|QUESTIONS FOR HUMAN:|^BLOCKED:/m)
  })

  it('lists the three hand-back tools in the review agent', async () => {
    const loaded = await loadStageAgentDefinition({ fs: { readText: readTextFile } } as never, { root, agent: 'review', prompt: 'p' })
    expect(loaded.ok && loaded.definition.tools).toEqual(expect.arrayContaining([HANDBACK_TOOL, REPORT_BLOCKED_TOOL, ASK_HUMAN_TOOL]))
  })

  it('gives the plan agent present_plan, and the hand-back to a stronger model', async () => {
    const loaded = await loadStageAgentDefinition({ fs: { readText: readTextFile } } as never, { root, agent: 'plan', prompt: 'p' })
    expect(loaded.ok && loaded.definition.tools).toEqual(expect.arrayContaining([PRESENT_PLAN_TOOL, HANDBACK_TOOL, REPORT_BLOCKED_TOOL, ASK_HUMAN_TOOL]))
  })

  it.each(STAGE_PIPELINE_SECTIONS)('injects a "%s" section of PIPELINE.md that names no retired label or command', async (title) => {
    const section = extractSection(await readFile(join(root, 'docs', 'PIPELINE.md'), 'utf8'), title)
    expect(section).not.toBeNull()
    expect(section).not.toMatch(/needsHuman|needs human|needsRevision|refreshBranch|readyForReview|planApproved|commands\.(tick|budget|worktrees)/)
  })
})

describe('loadFlowDefinition', () => {
  const load = (text: string | null) =>
    loadFlowDefinition({ fs: { readText: () => Promise.resolve(text === null ? { ok: false, message: 'missing' } : { ok: true, value: text }) } } as never, { root: resolve('root'), flow: 'scope' })
  const messageOf = (result: Awaited<ReturnType<typeof load>>): string => (result.ok ? '' : result.message)

  it('reads the description, body and tool lists', async () => {
    const loaded = await load('---\ndescription: Scopes work\ntools: Read, Grep\ndisallowedTools: Bash\n---\n\nDo the thing.\n')
    expect(loaded).toEqual({ ok: true, name: 'port-flow-scope', definition: { description: 'Scopes work', prompt: 'Do the thing.', tools: ['Read', 'Grep'], disallowedTools: ['Bash'] } })
  })

  it('omits empty tool lists and accepts CRLF', async () => {
    const loaded = await load('---\r\ndescription: d\r\ntools:\r\n---\r\nbody\r\n')
    expect(loaded).toEqual({ ok: true, name: 'port-flow-scope', definition: { description: 'd', prompt: 'body' } })
  })

  it('fails on a missing file', async () => {
    expect(messageOf(await load(null))).toContain('missing')
  })

  it('fails without a description', async () => {
    expect(messageOf(await load('---\ntools: Read\n---\nbody\n'))).toContain('description')
    expect(messageOf(await load('no frontmatter'))).toContain('description')
  })

  it('fails on an empty body', async () => {
    expect(messageOf(await load('---\ndescription: d\n---\n  \n'))).toContain('no prompt')
  })
})

describe('bundledArtifactsScript', () => {
  it('reads from resources/bin when packaged', () => {
    expect(bundledArtifactsScript({ isPackaged: true, mainDir: '/x/out/main', resourcesPath: '/res' })).toBe(join('/res', 'bin', 'artifacts.mjs'))
  })

  it('reads from the checkout in dev', () => {
    expect(bundledArtifactsScript({ isPackaged: false, mainDir: '/r/apps/desktop/out/main', resourcesPath: '/res' })).toBe(join('/r', 'apps/desktop/bin/artifacts.mjs'))
  })
})
