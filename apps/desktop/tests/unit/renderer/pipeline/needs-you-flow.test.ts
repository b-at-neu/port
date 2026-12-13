import { describe, expect, it } from 'vitest'
import { needsYouItems } from '@/renderer/pipeline/needs-you'
import { groupNeedsYou } from '@/renderer/pages/needs-you/groups'
import { needsYouLeadCopy } from '@/renderer/pages/needs-you/copy'
import type { PendingPermission, SessionKey } from '@/types/hosting'
import type { RepoId } from '@/utils/repos'
import { boardSnapshot, repositoryState } from '../../../support/board-snapshot'
import { sessionSnapshot } from '../../../support/session-snapshot'

const NOW = new Date('2026-01-01T00:00:00Z')
const FLOW = { name: 'scope', label: 'Scope', subject: 'a new epic' }

function permission(id: string, requestedAt: string, interaction: PendingPermission['interaction']): PendingPermission {
  return { permissionId: id, toolName: 'AskUserQuestion', input: {}, requestedAt, protectedPath: null, interaction } as unknown as PendingPermission
}

const QUESTION = { kind: 'question', questions: [{ question: 'Which repository?', header: 'Repo', multiSelect: false, options: [] }] } as const

function flowItems(sessions: Parameters<typeof needsYouItems>[2]) {
  return needsYouItems(boardSnapshot([repositoryState([])]), NOW, sessions).filter((item) => item.kind === 'flow-waiting')
}

describe('needsYouItems — flow sessions', () => {
  it('yields one flow-waiting item for a pending question, in the questions group', () => {
    const session = sessionSnapshot({ repoId: 'repo-a' as RepoId, flow: FLOW, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', QUESTION)] })
    const items = needsYouItems(boardSnapshot([repositoryState([])]), NOW, [session])
    expect(items.filter((item) => item.kind === 'flow-waiting')).toMatchObject([{ kind: 'flow-waiting', flowLabel: 'Scope', question: 'Which repository?', permissionId: 'p1', sessionKey: 'hosted-1' }])
    expect(groupNeedsYou(items).map((group) => group.key)).toEqual(['questions'])
  })

  it('yields one item for the oldest of several pending interactions', () => {
    const session = sessionSnapshot({ repoId: 'repo-a' as RepoId, flow: FLOW, pendingPermissions: [permission('late', '2026-01-01T00:05:00Z', QUESTION), permission('early', '2026-01-01T00:01:00Z', QUESTION)] })
    expect(flowItems([session])).toMatchObject([{ permissionId: 'early' }])
  })

  it('yields one item per scope session in one repository, each with its own subject', () => {
    const first = sessionSnapshot({ sessionKey: 'hosted-1' as SessionKey, repoId: 'repo-a' as RepoId, flow: { ...FLOW, subject: 'Add dark mode' }, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', QUESTION)] })
    const second = sessionSnapshot({ sessionKey: 'hosted-2' as SessionKey, repoId: 'repo-a' as RepoId, flow: { ...FLOW, subject: 'Fix login redirect' }, pendingPermissions: [permission('p2', '2026-01-01T00:01:00Z', QUESTION)] })
    expect(flowItems([first, second])).toMatchObject([
      { sessionKey: 'hosted-2', subject: 'Fix login redirect' },
      { sessionKey: 'hosted-1', subject: 'Add dark mode' },
    ])
  })

  it('has no question text for a plan approval, and says so in its copy', () => {
    const session = sessionSnapshot({ repoId: 'repo-a' as RepoId, flow: FLOW, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', { kind: 'plan', plan: 'Do it' })] })
    const [item] = flowItems([session])
    expect(item).toMatchObject({ question: null })
    expect(item === undefined ? '' : needsYouLeadCopy(item)).toBe('Scope has a plan for you to approve')
  })

  it('words a question as the flow asking it', () => {
    const session = sessionSnapshot({ repoId: 'repo-a' as RepoId, flow: FLOW, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', QUESTION)] })
    const [item] = flowItems([session])
    expect(item === undefined ? '' : needsYouLeadCopy(item)).toBe('Scope is asking: Which repository?')
  })

  it.each([
    ['a flow session with nothing pending', { flow: FLOW, pendingPermissions: [] }],
    ['a flow session waiting on an ordinary tool permission', { flow: FLOW, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', null)] }],
    ['an ordinary session with a pending question', { flow: null, pendingPermissions: [permission('p1', '2026-01-01T00:00:00Z', QUESTION)] }],
  ])('yields nothing for %s', (_name, overrides) => {
    expect(flowItems([sessionSnapshot({ repoId: 'repo-a' as RepoId, ...overrides })])).toEqual([])
  })
})
