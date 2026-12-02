import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundledArtifactsScript, loadStageAgentDefinition } from '@/main/dispatch/stage/bundle'
import { CHECK_ARTIFACT_TOOL } from '@/main/sessions/hosting/artifact-tool'
import { readTextFile } from '@/main/platform/files'

describe('loadStageAgentDefinition', () => {
  it("lists the check_artifact tool in the real review agent's tools", async () => {
    const root = join(import.meta.dirname, '../../../../../stage-prompts')
    const loaded = await loadStageAgentDefinition({ fs: { readText: readTextFile } } as never, { root, agent: 'review', prompt: 'p' })
    expect(loaded).toMatchObject({ ok: true, definition: { tools: expect.arrayContaining([CHECK_ARTIFACT_TOOL]) } })
  })
})

describe('bundledArtifactsScript', () => {
  it('reads from resources/bin when packaged', () => {
    expect(bundledArtifactsScript({ isPackaged: true, mainDir: '/x/out/main', resourcesPath: '/res' })).toBe(join('/res', 'bin', 'artifacts.mjs'))
  })

  it('reads from the checkout in dev', () => {
    expect(bundledArtifactsScript({ isPackaged: false, mainDir: '/r/apps/desktop/out/main', resourcesPath: '/res' })).toBe(join('/r', 'plugins/port/bin/artifacts.mjs'))
  })
})
