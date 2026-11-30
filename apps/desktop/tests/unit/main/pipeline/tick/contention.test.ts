// Runs parseFilesBlock/gateCandidates over the case table.
import { describe, expect, it } from 'vitest'
import { gateCandidates, parseFilesBlock } from '@/utils/pipeline/contention'
import type { ClaimedItem, GateDispatch, OccupiedEntry } from '@/utils/pipeline/contention'
import cases from './cases/contention.cases.json'

interface ParseFilesBlockCase {
  readonly function: 'parseFilesBlock'
  readonly name: string
  readonly input: string
  readonly expected: readonly string[] | null
}

interface GateCandidatesCase {
  readonly function: 'gateCandidates'
  readonly name: string
  readonly input: {
    readonly candidates: readonly ClaimedItem[]
    readonly occupiedSet: readonly OccupiedEntry[]
    readonly sharedFiles: readonly string[]
    readonly threshold: number
    readonly stacking: boolean
  }
  readonly expected: { readonly dispatch: readonly GateDispatch[]; readonly held: readonly { readonly item: number; readonly blockers: readonly number[] }[] }
}

type Case = ParseFilesBlockCase | GateCandidatesCase

const table = cases.cases as readonly Case[]

describe('contention — shared case table', () => {
  it('the table covers the fail-open row, the threshold boundary, the sharedFiles excusal, and fewest-conflicts-first', () => {
    expect(table.some((c) => c.name.includes('unstructured'))).toBe(true)
    expect(table.some((c) => c.name.includes('at threshold'))).toBe(true)
    expect(table.some((c) => c.name.includes('sharedFiles'))).toBe(true)
    expect(table.some((c) => c.name.includes('fewest-conflicts-first'))).toBe(true)
    expect(table.some((c) => c.name.includes('separate chains'))).toBe(true)
  })

  for (const row of table) {
    it(`${row.function} — ${row.name}`, () => {
      if (row.function === 'parseFilesBlock') {
        expect(parseFilesBlock(row.input)).toEqual(row.expected)
        return
      }
      const { candidates, occupiedSet, sharedFiles, threshold, stacking } = row.input
      const result = gateCandidates(candidates, occupiedSet, sharedFiles, threshold, stacking)
      expect({ dispatch: result.dispatch, held: result.held.map((h) => ({ item: h.item, blockers: h.blockers })) }).toEqual(row.expected)
    })
  }
})
