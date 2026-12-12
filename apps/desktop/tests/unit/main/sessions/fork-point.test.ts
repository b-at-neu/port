import { describe, expect, it } from 'vitest'
import { forkPoint, type ForkPoint } from '@/main/sessions/hosting/fork'
import { buildSessionOptions } from '@/main/sessions/hosting/options'
import { DEFAULT_SESSION_DEFAULTS } from '@/types/hosting'
import type { TranscriptEntry } from '@/utils/sessions/transcript'

const payload = { text: '', omittedChars: 0 }
const timestamp = '2026-01-01T00:00:00Z'

function user(uuid: string, parent?: string): TranscriptEntry {
  return { type: 'user-text', uuid, timestamp, text: payload, ...(parent === undefined ? {} : { parentToolUseId: parent }) }
}

function assistant(uuid: string): TranscriptEntry {
  return { type: 'assistant-text', uuid, timestamp, text: payload }
}

function call(uuid: string): TranscriptEntry {
  return { type: 'tool-call', uuid, timestamp, name: 'Bash', headline: 'ls', input: payload, result: null, diff: null, toolUseId: `${uuid}-tool` }
}

describe('forkPoint', () => {
  const cases: readonly { readonly name: string; readonly entries: readonly TranscriptEntry[]; readonly prompt: string; readonly fromStart: boolean; readonly expected: ForkPoint }[] = [
    { name: 'the second prompt forks at the preceding assistant text', entries: [user('u1'), assistant('a1'), user('u2'), assistant('a2')], prompt: 'u2', fromStart: true, expected: { kind: 'at', messageUuid: 'a1' } },
    { name: 'a turn ending in a tool call forks at that call', entries: [user('u1'), assistant('a1'), call('c1'), user('u2')], prompt: 'u2', fromStart: true, expected: { kind: 'at', messageUuid: 'c1' } },
    { name: 'the first prompt from the start is first', entries: [user('u1'), assistant('a1')], prompt: 'u1', fromStart: true, expected: { kind: 'first' } },
    { name: 'the first prompt of a partial window is missing', entries: [user('u1'), assistant('a1')], prompt: 'u1', fromStart: false, expected: { kind: 'missing' } },
    { name: 'an unknown uuid is missing', entries: [user('u1'), assistant('a1'), user('u2')], prompt: 'nope', fromStart: true, expected: { kind: 'missing' } },
    { name: 'a subagent prompt with the same uuid is ignored', entries: [user('u1'), assistant('a1'), user('u2', 'tool-1')], prompt: 'u2', fromStart: true, expected: { kind: 'missing' } },
    { name: 'a live fork point is missing', entries: [user('u1'), assistant('live-3'), user('u2')], prompt: 'u2', fromStart: true, expected: { kind: 'missing' } },
    { name: 'a subagent assistant entry is never a fork point', entries: [user('u1'), assistant('a1'), { ...assistant('a-sub'), parentToolUseId: 'tool-1' }, user('u2')], prompt: 'u2', fromStart: true, expected: { kind: 'at', messageUuid: 'a1' } },
    { name: 'earlier history supplies the fork point for a resumed first live prompt', entries: [user('h1'), assistant('h-a1'), user('u1'), assistant('a1')], prompt: 'u1', fromStart: false, expected: { kind: 'at', messageUuid: 'h-a1' } },
  ]

  it.each(cases)('$name', ({ entries, prompt, fromStart, expected }) => {
    expect(forkPoint(entries, prompt, fromStart)).toEqual(expected)
  })
})

describe('buildSessionOptions fork-at', () => {
  it('resumes at the message into a forked session', () => {
    const options = buildSessionOptions({
      mode: { kind: 'fork-at', sessionId: 's1', messageUuid: 'a1' },
      cwd: '/repo',
      executablePath: '/bin/claude',
      canUseTool: () => Promise.reject(new Error('unused')),
      defaults: DEFAULT_SESSION_DEFAULTS,
      stage: null,
      flow: null,
      env: null,
    })
    expect(options).toMatchObject({ resume: 's1', resumeSessionAt: 'a1', forkSession: true })
  })
})
