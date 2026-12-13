import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot, SessionPhase } from '@/types/hosting'
import { createSessionIndex } from '@/main/sessions/hosting/session-index'

const T0 = Date.parse('2026-01-01T12:00:00.000Z')

interface Step {
  readonly phase: SessionPhase
  readonly atSeconds: number
}

function snapshot(phase: SessionPhase): HostedSessionSnapshot {
  return {
    sessionKey: 'key-1',
    claudeSessionId: 'session-1',
    repoId: null,
    workspace: { folder: '/work', worktree: null },
    phase,
    startedAt: new Date(T0).toISOString(),
    usage: null,
    title: null,
    stage: null,
    operatorJoinedAt: null,
  } as unknown as HostedSessionSnapshot
}

async function run(steps: readonly Step[]) {
  let clock = T0
  const index = createSessionIndex({
    path: '/index.json',
    readJson: () => Promise.resolve({ ok: false, kind: 'not-found', message: 'missing' }),
    writeJsonAtomic: () => Promise.resolve({ ok: true, value: undefined }),
    now: () => new Date(clock),
  })
  await index.load()
  for (const step of steps) {
    clock = T0 + step.atSeconds * 1000
    index.observe(snapshot(step.phase))
  }
  return index.list()[0]?.lastActiveAt ?? null
}

const iso = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString()

describe('session index lastActiveAt stamping', () => {
  const cases: readonly { name: string; steps: readonly Step[]; expected: string | null }[] = [
    { name: 'streaming stamps', steps: [{ phase: 'streaming', atSeconds: 5 }], expected: iso(5) },
    {
      name: 'streaming then ready stamps at the transition',
      steps: [
        { phase: 'streaming', atSeconds: 5 },
        { phase: 'ready', atSeconds: 50 },
      ],
      expected: iso(50),
    },
    {
      name: 'ready then ready keeps the old stamp',
      steps: [
        { phase: 'streaming', atSeconds: 5 },
        { phase: 'ready', atSeconds: 50 },
        { phase: 'ready', atSeconds: 200 },
      ],
      expected: iso(50),
    },
    {
      name: 'a restamp within 30s while streaming is skipped',
      steps: [
        { phase: 'streaming', atSeconds: 5 },
        { phase: 'streaming', atSeconds: 20 },
      ],
      expected: iso(5),
    },
    {
      name: 'a restamp after 30s while streaming is kept',
      steps: [
        { phase: 'streaming', atSeconds: 5 },
        { phase: 'streaming', atSeconds: 40 },
      ],
      expected: iso(40),
    },
    {
      name: 'ended after ready keeps the stamp',
      steps: [
        { phase: 'streaming', atSeconds: 5 },
        { phase: 'ready', atSeconds: 50 },
        { phase: 'ended', atSeconds: 300 },
      ],
      expected: iso(50),
    },
    { name: 'never working stays unknown', steps: [{ phase: 'ready', atSeconds: 5 }], expected: null },
  ]
  it.each(cases)('$name', async ({ steps, expected }) => {
    expect(await run(steps)).toBe(expected)
  })
})

describe('session index load', () => {
  const base = { claudeSessionId: 's', repoId: null, cwd: '/w', branch: null, title: null, stage: null, startedAt: iso(0), endedAt: null, costUsd: null, operatorJoinedAt: null }

  async function loaded(entry: Record<string, unknown>) {
    const index = createSessionIndex({
      path: '/index.json',
      readJson: <T>() => Promise.resolve({ ok: true, value: { version: 1, entries: [entry] } as T } as const),
      writeJsonAtomic: () => Promise.resolve({ ok: true, value: undefined }),
      now: () => new Date(T0),
    })
    await index.load()
    return index.list()
  }

  it('loads a stored entry without lastActiveAt as null', async () => {
    expect((await loaded(base))[0]?.lastActiveAt).toBeNull()
  })

  it('keeps a stored string', async () => {
    expect((await loaded({ ...base, lastActiveAt: iso(9) }))[0]?.lastActiveAt).toBe(iso(9))
  })

  it('drops a row whose lastActiveAt is not a string', async () => {
    expect(await loaded({ ...base, lastActiveAt: 5 })).toEqual([])
  })
})

describe('session index find', () => {
  const tag = { name: 'scope', label: 'Scope', subject: 'x' }
  const row = { claudeSessionId: 's', repoId: null, cwd: '/w', branch: null, title: null, stage: null, flow: tag, startedAt: iso(0), endedAt: null, costUsd: null, operatorJoinedAt: null }

  function indexOf(read: () => Promise<{ ok: true; value: unknown } | { ok: false; kind: 'not-found'; message: string }>) {
    return createSessionIndex({
      path: '/index.json',
      readJson: read as never,
      writeJsonAtomic: () => Promise.resolve({ ok: true, value: undefined }),
      now: () => new Date(T0),
    })
  }

  it('finds a stored entry and misses an unknown id', async () => {
    const index = indexOf(() => Promise.resolve({ ok: true, value: { version: 1, entries: [row] } }))
    expect((await index.find('s'))?.flow).toEqual(tag)
    expect(await index.find('other')).toBeNull()
  })

  it('returns null for a malformed file', async () => {
    const index = indexOf(() => Promise.resolve({ ok: true, value: { version: 9, entries: 'nope' } }))
    expect(await index.find('s')).toBeNull()
  })

  it('reads the file once however often it is asked', async () => {
    let reads = 0
    const index = indexOf(() => {
      reads += 1
      return Promise.resolve({ ok: true, value: { version: 1, entries: [row] } })
    })
    await index.find('s')
    await index.find('s')
    expect(reads).toBe(1)
  })

  it('keeps an entry flow across a later snapshot without one', async () => {
    const index = indexOf(() => Promise.resolve({ ok: true, value: { version: 1, entries: [row] } }))
    await index.load()
    index.observe({ ...snapshot('ready'), claudeSessionId: 's', flow: null } as HostedSessionSnapshot)
    expect((await index.find('s'))?.flow).toEqual(tag)
  })
})
