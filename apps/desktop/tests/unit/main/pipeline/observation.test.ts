import { describe, expect, it } from 'vitest'
import { observationWrite } from '@/main/pipeline/observation'
import type { WriteObservation } from '@/types/dispatch'
import { reconciledItem } from '../../../support/board-snapshot'

const conflict: WriteObservation = { kind: 'refresh', number: 7, itemKind: 'pull-request', from: 'review', headRefOid: 'sha1', count: 1, cause: 'conflict' }

describe('observationWrite — Rebase required', () => {
  it.each([
    { name: "the pull request's own base", baseRefName: 'feat-a', named: 'feat-a' },
    { name: 'the integration branch when the base is unread', baseRefName: null, named: 'dev' },
  ])('names $name', ({ baseRefName, named }) => {
    const plan = observationWrite(conflict, reconciledItem({ kind: 'pull-request', number: 7, baseRefName }), 'dev')
    expect(plan.comment).toContain(`Conflicts with \`${named}\` at \`sha1\``)
  })
})
