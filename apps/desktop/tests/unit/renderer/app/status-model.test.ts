import { describe, expect, it } from 'vitest'
import { footerStatus } from '@/renderer/app/status-model'
import type { ConnectionLine } from '@/types/settings'

function line(key: string, tone: ConnectionLine['tone']): ConnectionLine {
  return { key, label: key, state: 'state', age: null, tone }
}

describe('footerStatus', () => {
  it.each([
    { name: 'all success', lines: [line('a', 'success'), line('b', 'success')], expected: 'success' },
    { name: 'one idle', lines: [line('a', 'success'), line('b', 'idle')], expected: 'idle' },
    { name: 'attention beats idle', lines: [line('a', 'idle'), line('b', 'attention')], expected: 'attention' },
    { name: 'danger beats attention', lines: [line('a', 'attention'), line('b', 'danger')], expected: 'danger' },
    { name: 'pending claude alongside a stale repository', lines: [line('claude', 'idle'), line('repo', 'danger')], expected: 'danger' },
  ] as const)('$name', ({ lines, expected }) => {
    expect(footerStatus(lines).status).toBe(expected)
  })
})
