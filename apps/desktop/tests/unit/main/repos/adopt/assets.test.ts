import { describe, expect, it } from 'vitest'
import { artifactsWorkflow } from '@/main/repos/adopt/assets'
import { buildArtifactsWorkflow } from '@/main/repos/adopt/workflows'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

describe('bundled adoption copies', () => {
  it('renders the artifacts workflow without a repository copy of the checker or an open placeholder', () => {
    const built = buildArtifactsWorkflow({ existing: null, vocabulary: resolveDisplayVocabulary({}), releaseRepo: 'b-at-neu/port', appVersion: '1.6.4' })
    if (!built.ok) throw new Error(built.reason)
    expect(built.content).not.toContain('scripts/port-artifacts.mjs')
    expect(built.content).not.toMatch(/\{\{\w+\}\}/)
    expect(artifactsWorkflow).toContain('{{releaseRef}}')
  })
})
