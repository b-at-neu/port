import { describe, expect, it } from 'vitest'
import { phaseLabelFor, phaseToneFor } from '@/renderer/pipeline/row-model'
import type { BoardItemRow } from '@/types/board'
import { columnOf, STAGE_COLUMN, STAGE_TABLE, stageRowOf } from '@/utils/pipeline/stages'
import type { Stage } from '@/utils/pipeline/ticket'

function rowAt(stage: Stage, live: boolean): BoardItemRow {
  return {
    item: { status: 'waiting' },
    displayStatus: { status: 'waiting' },
    autoApproving: false,
    stack: null,
    view: { stage, status: { kind: 'queued', reason: 'new' } },
    liveStage: live ? { agent: 'revise' } : null,
  } as unknown as BoardItemRow
}

describe('phaseLabelFor', () => {
  it.each([
    ['a dispatched refresh', 'refresh', true, STAGE_TABLE.refresh.running.name],
    ['a dispatched revise', 'revise', true, STAGE_TABLE.revise.running.name],
    ['a queued refresh', 'refresh', false, STAGE_TABLE.refresh.queued.name],
    ['a queued revise', 'revise', false, STAGE_TABLE.revise.queued.name],
  ] as const)('%s', (_name, stage, live, expected) => {
    expect(phaseLabelFor(rowAt(stage, live))).toBe(expected)
  })

  it('a live revise session under a review ticket reads the review stage in text, colour and column', () => {
    const row = rowAt('review', true)
    expect(phaseLabelFor(row)).toBe(stageRowOf(row.view).name)
    expect(phaseToneFor(row).palette).toBe(stageRowOf(row.view).palette)
    expect(columnOf(row.view)).toBe(STAGE_COLUMN.review)
  })
})
