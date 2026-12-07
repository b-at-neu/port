import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { approvalCheck, artifactsWorkflow, permissionsBase, trackerScript } from '@/main/repos/adopt/assets'
import { buildArtifactsWorkflow } from '@/main/repos/adopt/workflows'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const ROOT = new URL('../../../../../../../', import.meta.url)
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8')

describe('bundled adoption copies', () => {
  it.each([
    ['permissions.base.json', JSON.stringify(permissionsBase), JSON.stringify(JSON.parse(read('plugins/port/templates/permissions.base.json')))],
    ['approval-check.yml', approvalCheck, read('plugins/port/templates/approval-check.yml')],
    ['tracker.mjs', trackerScript, read('plugins/port/tools/tracker.mjs')],
  ])('%s equals its plugin source', (_name, bundled, source) => {
    expect(bundled).toBe(source)
  })

  it('renders the artifacts workflow without a repository copy of the checker or an open placeholder', () => {
    const built = buildArtifactsWorkflow({ existing: null, vocabulary: resolveDisplayVocabulary({}), releaseRepo: 'b-at-neu/port', appVersion: '1.6.4' })
    if (!built.ok) throw new Error(built.reason)
    expect(built.content).not.toContain('scripts/port-artifacts.mjs')
    expect(built.content).not.toMatch(/\{\{\w+\}\}/)
    expect(artifactsWorkflow).toContain('{{releaseRef}}')
  })
})
