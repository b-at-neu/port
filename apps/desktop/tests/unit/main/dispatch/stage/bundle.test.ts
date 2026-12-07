import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundledArtifactsScript, loadFlowDefinition, loadStageAgentDefinition } from '@/main/dispatch/stage/bundle'
import { CHECK_ARTIFACT_TOOL } from '@/main/sessions/hosting/artifact-tool'
import { readTextFile } from '@/main/platform/files'

describe('loadStageAgentDefinition', () => {
  it("lists the check_artifact tool in the real review agent's tools", async () => {
    const root = join(import.meta.dirname, '../../../../../stage-prompts')
    const loaded = await loadStageAgentDefinition({ fs: { readText: readTextFile } } as never, { root, agent: 'review', prompt: 'p' })
    expect(loaded.ok && loaded.definition.tools).toContain(CHECK_ARTIFACT_TOOL)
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
    expect(bundledArtifactsScript({ isPackaged: false, mainDir: '/r/apps/desktop/out/main', resourcesPath: '/res' })).toBe(join('/r', 'plugins/port/tools/artifacts.mjs'))
  })
})
