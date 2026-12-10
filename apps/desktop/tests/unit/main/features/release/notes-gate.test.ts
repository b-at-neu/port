import { describe, expect, it } from 'vitest'
import { createNotesGate } from '@/main/features/release/notes/gate'

describe('release notes gate', () => {
  it('refuses the card until the release was read', () => {
    const gate = createNotesGate()
    expect(gate.ready()).not.toBeNull()
    gate.recordRead('1.4.0')
    expect(gate.ready()).toBeNull()
  })

  it('hands out nothing before an approval', () => {
    const gate = createNotesGate()
    gate.recordRead('1.4.0')
    expect(gate.take()).toBeNull()
  })

  it('hands out the approved notes once', () => {
    const gate = createNotesGate()
    gate.recordRead('1.4.0')
    gate.approve('- edited')
    expect(gate.take()).toEqual({ version: '1.4.0', notes: '- edited' })
    expect(gate.take()).toBeNull()
  })

  it('hands out nothing when approved without a read', () => {
    const gate = createNotesGate()
    gate.approve('- notes')
    expect(gate.take()).toBeNull()
  })

  it('keeps the latest approval', () => {
    const gate = createNotesGate()
    gate.recordRead('1.4.0')
    gate.approve('first')
    gate.approve('second')
    expect(gate.take()?.notes).toBe('second')
  })
})
