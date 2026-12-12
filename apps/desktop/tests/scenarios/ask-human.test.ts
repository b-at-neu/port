// A stage session asks the operator through `ask_human`: the answer returns in the same turn, and a session cut off while asking ends interrupted.
import { describe, expect, it, vi } from 'vitest'
import { resumedImplSession } from '../support/hosted-stage'

const QUESTIONS = {
  questions: [
    { question: 'Which branch?', header: 'Branch', options: [{ label: 'main' }, { label: 'dev', description: 'the integration branch' }] },
    { question: 'Which checks?', header: 'Checks', multiSelect: true, options: [{ label: 'lint' }, { label: 'types' }] },
  ],
}

describe('ask_human', () => {
  it('records the pending questions, and the operator’s answers come back as the tool result', async () => {
    const session = await resumedImplSession()
    const result = session.askHuman(QUESTIONS)

    await vi.waitFor(() => expect(session.run().asking).not.toBeNull())
    expect(session.run().asking?.questions.map((entry) => entry.header)).toEqual(['Branch', 'Checks'])
    const pending = session.hostedStore.snapshotOf(session.sessionKey)?.pendingPermissions ?? []
    expect(pending).toHaveLength(1)
    expect(pending[0]?.interaction).toMatchObject({ kind: 'question' })

    const answered = session.hostedStore.answerQuestion(session.sessionKey, pending[0]?.permissionId ?? '', { 'Which branch?': 'dev', 'Which checks?': 'lint, types' })
    expect(answered).toEqual({ ok: true })

    const settled = await result
    expect(settled.isError).toBeUndefined()
    expect(settled.content[0]?.text).toContain('dev')
    expect(settled.content[0]?.text).toContain('lint, types')
    expect(session.hostedStore.snapshotOf(session.sessionKey)?.pendingPermissions).toEqual([])
    await vi.waitFor(() => expect(session.run().asking).toBeNull())
  })

  it('a session closed while asking denies the call and ends the run interrupted with its worktree kept', async () => {
    const session = await resumedImplSession()
    const result = session.askHuman(QUESTIONS)
    await vi.waitFor(() => expect(session.run().asking).not.toBeNull())

    await session.hostedStore.close(session.sessionKey)

    expect((await result).isError).toBe(true)
    await vi.waitFor(() => expect(session.run().interruption).not.toBeNull())
    expect(session.run()).toMatchObject({ outcome: 'interrupted', asking: null, worktree: { path: '/wt/run-1' } })
  })
})
