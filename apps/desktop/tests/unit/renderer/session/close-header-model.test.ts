import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { closeFlowOf, closeLandingOf, headerPillOf } from '@/renderer/session/model'
import { NEEDS_YOU_PILL } from '@/renderer/session/copy'
import { STAGE_TABLE } from '@/utils/pipeline/stages'

type CloseInput = Pick<HostedSessionSnapshot, 'stage' | 'phase' | 'workspace'>

const STAGE = { agent: 'impl', number: 7, kind: 'issue' } as const

function closeInput(phase: HostedSessionSnapshot['phase'], options: { readonly stage?: boolean; readonly worktree?: boolean }): CloseInput {
  return {
    stage: options.stage === true ? STAGE : null,
    phase,
    workspace: { worktree: options.worktree === true ? { path: '/wt', branch: 'b' } : null },
  } as unknown as CloseInput
}

describe('closeFlowOf', () => {
  it('confirms before closing a live stage session', () => {
    expect(closeFlowOf(closeInput('streaming', { stage: true, worktree: true }))).toBe('stage-confirm')
    expect(closeFlowOf(closeInput('ready', { stage: true }))).toBe('stage-confirm')
  })

  it('closes an ended stage session immediately', () => {
    expect(closeFlowOf(closeInput('ended', { stage: true, worktree: true }))).toBe('immediate')
  })

  it('asks the worktree question for an own session with a worktree', () => {
    expect(closeFlowOf(closeInput('streaming', { worktree: true }))).toBe('worktree-choice')
    expect(closeFlowOf(closeInput('ended', { worktree: true }))).toBe('worktree-choice')
  })

  it('confirms a working own session without a worktree and closes an idle one at once', () => {
    expect(closeFlowOf(closeInput('streaming', {}))).toBe('working-confirm')
    expect(closeFlowOf(closeInput('interrupting', {}))).toBe('working-confirm')
    expect(closeFlowOf(closeInput('ready', {}))).toBe('immediate')
    expect(closeFlowOf(closeInput('ended', {}))).toBe('immediate')
  })
})

describe('closeLandingOf', () => {
  const base = { closedKey: 's1', onScreenKey: 's1', closedRepo: 'a/one', lastRepo: 'a/two', readyRepoIds: ['a/one', 'a/two'] as never[] }

  it('lands on the closed session repo when it is on screen', () => {
    expect(closeLandingOf(base)).toEqual({ repo: 'a/one' })
  })

  it('stays put when another session or no session is on screen', () => {
    expect(closeLandingOf({ ...base, onScreenKey: 's2' })).toBeNull()
    expect(closeLandingOf({ ...base, onScreenKey: null })).toBeNull()
  })

  it('falls back to the last repo when the session repo is not ready or absent', () => {
    expect(closeLandingOf({ ...base, readyRepoIds: ['a/two'] as never[] })).toEqual({ repo: 'a/two' })
    expect(closeLandingOf({ ...base, closedRepo: null })).toEqual({ repo: 'a/two' })
  })

  it('falls back to the first ready repo, or none', () => {
    expect(closeLandingOf({ ...base, closedRepo: null, lastRepo: null, readyRepoIds: ['a/three'] as never[] })).toEqual({ repo: 'a/three' })
    expect(closeLandingOf({ ...base, readyRepoIds: [] })).toEqual({ repo: null })
  })
})

describe('headerPillOf', () => {
  it('shows nothing for an own session that waits on nobody', () => {
    expect(headerPillOf({ pendingPermissions: [], stage: null })).toBeNull()
  })

  it('shows the stage phase for a stage session', () => {
    const pill = headerPillOf({ pendingPermissions: [], stage: STAGE })
    expect(pill).not.toBeNull()
    expect(pill?.label).not.toBe(NEEDS_YOU_PILL)
  })

  it('shows the refresh stage for a refresh-tagged session and the revise phase for an untagged one', () => {
    const refresh = headerPillOf({ pendingPermissions: [], stage: { agent: 'revise', number: 7, kind: 'issue', stage: 'refresh' } })
    expect(refresh?.label).toBe(STAGE_TABLE.refresh.running.name)
    expect(refresh?.tone.palette).toBe('refresh')
    const old = headerPillOf({ pendingPermissions: [], stage: { agent: 'revise', number: 7, kind: 'issue' } })
    expect(old?.label).toBe(STAGE_TABLE.revise.running.name)
    expect(old?.tone.palette).toBe('revise')
  })

  it('shows Needs you whenever a permission is pending, stage or not', () => {
    const pending = [{ permissionId: 'p', toolName: 'Bash', requestedAt: '2026-01-01T00:00:00.000Z', interaction: null }] as unknown as HostedSessionSnapshot['pendingPermissions']
    expect(headerPillOf({ pendingPermissions: pending, stage: null })?.label).toBe(NEEDS_YOU_PILL)
    expect(headerPillOf({ pendingPermissions: pending, stage: STAGE })?.label).toBe(NEEDS_YOU_PILL)
  })
})
