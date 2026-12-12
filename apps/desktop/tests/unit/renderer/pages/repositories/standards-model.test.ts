import { describe, expect, it } from 'vitest'
import { standardsView } from '@/renderer/pages/repositories/standards-model'
import type { DocState } from '@/types/analyze'
import type { SessionKey } from '@/types/hosting'

const now = new Date('2026-12-07T12:00:00Z')
const unset: DocState = { path: null, state: 'unset', updatedAt: null }
const base = { ok: true, engineering: unset, design: unset, running: null } as const

describe('standardsView', () => {
  it('offers the first analysis when nothing is configured', () => {
    expect(standardsView(base, now)).toEqual({ summary: 'No engineering standards yet.', action: 'analyze', design: null })
  })

  it('offers a re-run with the document age', () => {
    const engineering: DocState = { path: 'docs/ENGINEERING.md', state: 'present', updatedAt: '2026-12-04T12:00:00Z' }
    expect(standardsView({ ...base, engineering }, now)).toEqual({ summary: 'Engineering: docs/ENGINEERING.md · updated 3d ago', action: 're-analyze', design: null })
  })

  it('names a present design document', () => {
    const design: DocState = { path: 'docs/DESIGN.md', state: 'present', updatedAt: null }
    expect(standardsView({ ...base, design }, now).design).toBe('Design: docs/DESIGN.md')
  })

  it('explains a configured document that is not on the integration branch', () => {
    const engineering: DocState = { path: 'docs/ENGINEERING.md', state: 'missing', updatedAt: null }
    expect(standardsView({ ...base, engineering }, now)).toMatchObject({ action: 'analyze', summary: "docs/ENGINEERING.md is configured but isn't on the integration branch." })
  })

  it('points at the running analysis first', () => {
    expect(standardsView({ ...base, running: 'k' as SessionKey }, now)).toMatchObject({ action: 'open-session', summary: 'An analysis is running.' })
  })
})
