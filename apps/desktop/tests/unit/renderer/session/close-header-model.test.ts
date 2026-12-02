import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { closeFlowOf, headerPillOf } from '@/renderer/session/model'
import { NEEDS_YOU_PILL } from '@/renderer/session/copy'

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

describe('headerPillOf', () => {
  it('shows nothing for an own session that waits on nobody', () => {
    expect(headerPillOf({ pendingPermissions: [], stage: null })).toBeNull()
  })

  it('shows the stage phase for a stage session', () => {
    const pill = headerPillOf({ pendingPermissions: [], stage: STAGE })
    expect(pill).not.toBeNull()
    expect(pill?.label).not.toBe(NEEDS_YOU_PILL)
  })

  it('shows Needs you whenever a permission is pending, stage or not', () => {
    const pending = [{ permissionId: 'p', toolName: 'Bash', requestedAt: '2026-01-01T00:00:00.000Z', interaction: null }] as unknown as HostedSessionSnapshot['pendingPermissions']
    expect(headerPillOf({ pendingPermissions: pending, stage: null })?.label).toBe(NEEDS_YOU_PILL)
    expect(headerPillOf({ pendingPermissions: pending, stage: STAGE })?.label).toBe(NEEDS_YOU_PILL)
  })
})
