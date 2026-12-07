import { describe, expect, it } from 'vitest'
import { releaseRefOf } from '@/main/repos/adopt/assets'
import { buildApprovalCheck, buildArtifactsWorkflow, buildTrackerScript } from '@/main/repos/adopt/workflows'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const vocabulary = resolveDisplayVocabulary({})

function content(build: ReturnType<typeof buildApprovalCheck>): string {
  if (!build.ok) throw new Error(build.reason)
  return build.content
}

describe('buildApprovalCheck', () => {
  it('renders the five blocking labels on indented lines', () => {
    const text = content(buildApprovalCheck({ existing: null, integration: 'dev', vocabulary }))
    expect(text).toContain('BLOCKING_LABELS="needs you\n          planning\n          implementing\n          reviewing\n          revising"')
    expect(text).toContain('branches: [dev]')
    expect(text).not.toMatch(/\{\{\w+\}\}/)
  })

  it('flows renamed labels through', () => {
    const renamed = resolveDisplayVocabulary({ labels: { port: 'robot' }, states: { approved: 'lgtm' } })
    const text = content(buildApprovalCheck({ existing: null, integration: 'dev', vocabulary: renamed }))
    expect(text).toContain("contains(github.event.pull_request.labels.*.name, 'robot')")
    expect(text).toContain("grep -Fixq \"lgtm\"")
  })

  it('refuses a label that cannot sit in a workflow', () => {
    const unsafe = resolveDisplayVocabulary({ states: { approved: "it's fine" } })
    const built = buildApprovalCheck({ existing: null, integration: 'dev', vocabulary: unsafe })
    expect(built.ok).toBe(false)
    expect(!built.ok && built.reason).toContain("it's fine")
  })

  it('reports an identical render as current and a different one as an update', () => {
    const fresh = buildApprovalCheck({ existing: null, integration: 'dev', vocabulary })
    expect(fresh).toMatchObject({ change: 'create', summary: 'Add the approval check workflow, gating pull requests into `dev`' })
    expect(buildApprovalCheck({ existing: content(fresh), integration: 'dev', vocabulary })).toMatchObject({ change: 'none', summary: 'The approval check workflow is already current' })
    const updated = buildApprovalCheck({ existing: 'old', integration: 'dev', vocabulary })
    expect(updated.ok && updated.change).toBe('edit')
    expect(updated.ok && updated.summary).toBe('Update the approval check workflow, gating pull requests into `dev`')
  })
})

describe('releaseRefOf', () => {
  it.each([
    ['1.6.4', 'v1.6.4'],
    ['1.6.4-dev', null],
    ['0.0.0-test', null],
  ])('%s', (version, ref) => {
    expect(releaseRefOf(version)).toBe(ref)
  })
})

describe('buildArtifactsWorkflow', () => {
  const build = (appVersion: string, existing: string | null = null) => buildArtifactsWorkflow({ existing, vocabulary, releaseRepo: 'b-at-neu/port', appVersion })

  it('pins a release tag', () => {
    expect(content(build('1.6.4'))).toContain('https://raw.githubusercontent.com/b-at-neu/port/v1.6.4/plugins/port/tools/artifacts.mjs')
    expect(build('1.6.4')).toMatchObject({ summary: "Add the artifacts workflow, running port `v1.6.4`'s checker in CI" })
  })

  it('pins main for a build that is not a release', () => {
    expect(content(build('1.6.4-dev'))).toContain('/b-at-neu/port/main/plugins/port/tools/artifacts.mjs')
    expect(build('1.6.4-dev')).toMatchObject({ summary: "Add the artifacts workflow, running port `main`'s checker in CI (this build isn't a release)" })
  })

  it('reports an identical render as current', () => {
    expect(build('1.6.4', content(build('1.6.4')))).toMatchObject({ change: 'none', summary: 'The artifacts workflow is already current' })
  })

  it('refuses an unsafe label', () => {
    const unsafe = resolveDisplayVocabulary({ labels: { port: 'a$b' } })
    expect(buildArtifactsWorkflow({ existing: null, vocabulary: unsafe, releaseRepo: 'b-at-neu/port', appVersion: '1.6.4' })).toMatchObject({ ok: false })
  })
})

describe('buildTrackerScript', () => {
  it('writes the copy at the shared path and recognises it as current', () => {
    const fresh = buildTrackerScript(null)
    expect(fresh).toMatchObject({ ok: true, path: 'scripts/port-tracker.mjs', change: 'create' })
    expect(buildTrackerScript(fresh.ok ? fresh.content : null)).toMatchObject({ change: 'none', summary: '`scripts/port-tracker.mjs` is already current' })
  })
})
