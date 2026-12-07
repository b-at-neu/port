import { describe, expect, it } from 'vitest'
import { dotFor } from '@/renderer/app/session-row-model'
import type { PendingPermission } from '@/types/hosting'
import { sessionSnapshot } from '../../../support/session-snapshot'

const FLOW = { name: 'scope', label: 'Scope', subject: 'a new epic' }
const WAITING = [{ permissionId: 'p1', toolName: 'Bash', input: {}, requestedAt: '2026-01-01T00:00:00Z', protectedPath: null, interaction: null }] as unknown as PendingPermission[]

describe('dotFor', () => {
  it.each([
    ['an idle flow session', { flow: FLOW, phase: 'ready' as const }, 'bg-phase-flow-dot'],
    ['a flow session mid-turn', { flow: FLOW, phase: 'streaming' as const }, 'bg-phase-flow-dot animate-pulse'],
    ['a flow session waiting on the operator', { flow: FLOW, phase: 'streaming' as const, pendingPermissions: WAITING }, 'bg-phase-needs-you-dot animate-pulse'],
    ['an ended flow session', { flow: FLOW, phase: 'ended' as const }, 'bg-idle-dot'],
    ['an ordinary idle session', { flow: null, phase: 'ready' as const }, 'bg-idle-dot'],
    ['an ordinary working session', { flow: null, phase: 'streaming' as const }, 'bg-working-dot'],
  ])('paints %s', (_name, overrides, className) => {
    expect(dotFor(sessionSnapshot(overrides)).className).toBe(className)
  })
})
