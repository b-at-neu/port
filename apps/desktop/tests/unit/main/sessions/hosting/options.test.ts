import { describe, expect, it } from 'vitest'
import { STAGE_AUTO_COMPACT_WINDOW, buildSessionOptions } from '@/main/sessions/hosting/options'
import { DEFAULT_SESSION_DEFAULTS, type SessionStartMode } from '@/types/hosting'

type Params = Parameters<typeof buildSessionOptions>[0]

const base = { cwd: '/repo', executablePath: '/bin/claude', canUseTool: () => Promise.reject(new Error('unused')), defaults: DEFAULT_SESSION_DEFAULTS, env: null }

function stage(selfContained: boolean, disabledPlugins: readonly string[] = []): NonNullable<Params['stage']> {
  return {
    agent: { name: 'impl', definition: { description: 'impl', prompt: 'p' }, selfContained },
    instructionsRoot: '/bundle',
    portServer: { type: 'sdk', name: 'port' } as NonNullable<Params['stage']>['portServer'],
    model: 'sonnet',
    disabledPlugins,
    skills: [],
  }
}

const flow: NonNullable<Params['flow']> = {
  agent: 'flow',
  definition: { description: 'flow', prompt: 'p' },
  mcpServer: null,
  toolNames: [],
  pauseToolNames: [],
  policy: () => ({ kind: 'allow' }),
}

const modes: readonly SessionStartMode[] = [{ kind: 'fresh' }, { kind: 'resume', sessionId: 's1' }]

describe('buildSessionOptions settings', () => {
  it.each(modes.flatMap((mode) => [true, false].map((selfContained) => ({ kind: mode.kind, mode, selfContained }))))('gives a $kind stage session the five-minute cache (selfContained $selfContained)', ({ mode, selfContained }) => {
    const options = buildSessionOptions({ ...base, mode, stage: stage(selfContained), flow: null })
    expect(options.settings).toMatchObject({ promptCacheTtl: '5m' })
  })

  it('keeps the other stage settings beside it', () => {
    const options = buildSessionOptions({ ...base, mode: { kind: 'fresh' }, stage: stage(true, ['a@b']), flow: null })
    expect(options.settings).toEqual({ promptCacheTtl: '5m', enabledPlugins: { 'a@b': false }, autoCompactWindow: STAGE_AUTO_COMPACT_WINDOW })
  })

  it.each(modes.flatMap((mode) => [{ session: 'flow', flow }, { session: 'operator', flow: null }].map((row) => ({ ...row, kind: mode.kind, mode }))))('sends a $kind $session session no settings', ({ mode, flow }) => {
    expect('settings' in buildSessionOptions({ ...base, mode, stage: null, flow })).toBe(false)
  })
})
