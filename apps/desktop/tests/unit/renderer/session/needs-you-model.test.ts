import { describe, expect, it } from 'vitest'
import { needsYouOf } from '@/renderer/session/model'
import { excludingSession, permissionsFor } from '@/renderer/session/permission/queue'
import type { PendingPermission, SessionKey } from '@/types/hosting'
import { sessionSnapshot } from '@/../tests/support/session-snapshot'

function pending(permissionId: string, requestedAt: string, interaction: PendingPermission['interaction'] = null): PendingPermission {
  return { permissionId, toolName: 'Bash', input: { command: 'ls' }, title: null, displayName: null, description: null, decisionReason: null, blockedPath: null, protectedPath: null, agentId: null, requestedAt, sessionGrant: null, interaction }
}

describe('needsYouOf', () => {
  it('is null when nothing is pending', () => {
    expect(needsYouOf({ pendingPermissions: [] })).toBeNull()
  })

  it.each([
    ['the oldest permission', [pending('b', '2026-01-01T00:00:02Z'), pending('a', '2026-01-01T00:00:01Z')], 'a', 'permission'],
    ['an older question over a newer permission', [pending('perm', '2026-01-01T00:00:02Z'), pending('ask', '2026-01-01T00:00:01Z', { kind: 'question', questions: [] })], 'ask', 'interaction'],
    ['an older permission over a newer plan', [pending('plan', '2026-01-01T00:00:02Z', { kind: 'plan', plan: 'p' }), pending('perm', '2026-01-01T00:00:01Z')], 'perm', 'permission'],
    ['the lower id when times tie', [pending('b', '2026-01-01T00:00:01Z'), pending('a', '2026-01-01T00:00:01Z')], 'a', 'permission'],
  ] as const)('picks %s', (_name, pendingPermissions, id, kind) => {
    const picked = needsYouOf({ pendingPermissions })
    expect(picked?.permission.permissionId).toBe(id)
    expect(picked?.kind).toBe(kind)
  })
})

describe('permissionsFor', () => {
  it('lists a session’s plain permissions and leaves interactions to their cards', () => {
    const snapshot = sessionSnapshot({ pendingPermissions: [pending('perm', '2026-01-01T00:00:02Z'), pending('ask', '2026-01-01T00:00:01Z', { kind: 'plan', plan: 'p' })] })
    expect(permissionsFor(snapshot).map((item) => item.permission.permissionId)).toEqual(['perm'])
  })
})

describe('excludingSession', () => {
  const a = permissionsFor(sessionSnapshot({ sessionKey: 'hosted-a' as SessionKey, pendingPermissions: [pending('a1', '2026-01-01T00:00:01Z')] }))
  const b = permissionsFor(sessionSnapshot({ sessionKey: 'hosted-b' as SessionKey, pendingPermissions: [pending('b1', '2026-01-01T00:00:02Z')] }))
  const items = [...a, ...b]

  it.each([
    ['no selected session keeps everything', null, ['a1', 'b1']],
    ['the selected session is dropped', 'hosted-a', ['b1']],
    ['a session with no prompts drops nothing', 'hosted-z', ['a1', 'b1']],
  ] as const)('%s', (_name, selected, expected) => {
    expect(excludingSession(items, selected as SessionKey | null).map((item) => item.permission.permissionId)).toEqual(expected)
  })
})
