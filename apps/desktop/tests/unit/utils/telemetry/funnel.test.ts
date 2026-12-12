import { describe, expect, it } from 'vitest'
import { NO_TOOL_VERSIONS } from '@/utils/telemetry/versions'
import { checkFailureReason, claudePreflight, downloadFailureReason, ghPreflight, gitPreflight, launchEvents, type LaunchInput } from '@/utils/telemetry/funnel'

const names = (input: LaunchInput) => launchEvents(input).map((emitted) => emitted.event)
const versions = NO_TOOL_VERSIONS

describe('launchEvents', () => {
  it('reports a fresh install as a first launch, then the launch', () => {
    expect(launchEvents({ stored: null, unreadable: false, current: '1.5.0', hasRegistry: false, versions })).toEqual([
      { event: 'first_launch', props: {} },
      { event: 'app_launched', props: { previous_app_version: null, ...versions } },
    ])
  })

  it('carries the tool versions onto app_launched', () => {
    const probed = { claude_version: '2.1.0', gh_version: '2.63.0', git_version: '2.47.1', plugin_version: null }
    expect(launchEvents({ stored: '1.5.0', unreadable: false, current: '1.5.0', hasRegistry: true, versions: probed })).toEqual([
      { event: 'app_launched', props: { previous_app_version: null, ...probed } },
    ])
  })

  it('does not call a missing file a first launch when a registry exists', () => {
    expect(names({ stored: null, unreadable: false, current: '1.5.0', hasRegistry: true, versions })).toEqual(['app_launched'])
  })

  it('records the old and new version on an upgrade', () => {
    expect(launchEvents({ stored: '1.4.0', unreadable: false, current: '1.5.0', hasRegistry: true, versions })).toEqual([
      { event: 'app_launched', props: { previous_app_version: '1.4.0', ...versions } },
      { event: 'update_installed', props: { to_version: '1.5.0' } },
    ])
  })

  it('logs a downgrade but not an install', () => {
    expect(launchEvents({ stored: '1.6.0', unreadable: false, current: '1.5.0', hasRegistry: true, versions })).toEqual([{ event: 'app_launched', props: { previous_app_version: '1.6.0', ...versions } }])
  })

  it.each([
    ['the same version', '1.5.0', false],
    ['an unreadable file', '1.4.0', true],
    ['a stored value that is not semver', 'next', false],
  ])('sends no previous version for %s', (_name, stored, unreadable) => {
    expect(launchEvents({ stored, unreadable, current: '1.5.0', hasRegistry: false, versions })).toEqual([{ event: 'app_launched', props: { previous_app_version: null, ...versions } }])
  })

  it('reports neither a first launch nor an upgrade for an unreadable file with no stored value', () => {
    expect(names({ stored: null, unreadable: true, current: '1.5.0', hasRegistry: false, versions })).toEqual(['app_launched'])
  })
})

describe('preflight outcomes', () => {
  it.each([
    ['verified', false, true, 'ok'],
    ['unverified', false, true, 'ok'],
    ['verified', true, false, 'outdated'],
    ['cli-missing', false, false, 'missing'],
    ['bundled-fallback', false, false, 'missing'],
    ['unauthenticated', false, false, 'unauthenticated'],
    ['token-stale', false, false, 'unauthenticated'],
    ['cli-unusable', false, false, 'error'],
    ['policy-refused', false, false, 'error'],
    ['probe-failed', false, false, 'error'],
  ] as const)('maps the claude diagnosis %s (below minimum: %s)', (diagnosis, belowMinimum, passed, reason) => {
    expect(claudePreflight(diagnosis, belowMinimum)).toEqual({ check: 'claude', passed, reason })
  })

  it.each([
    ['signed-in', true, 'ok'],
    ['signed-out', false, 'unauthenticated'],
    ['missing', false, 'missing'],
    ['unknown', false, 'error'],
  ] as const)('maps the gh status %s', (kind, passed, reason) => {
    expect(ghPreflight(kind)).toEqual({ check: 'gh', passed, reason })
  })

  it('maps a git run to ok, missing or error', () => {
    expect(gitPreflight({ ok: true, stdout: '', stderr: '' })).toEqual({ check: 'git', passed: true, reason: 'ok' })
    expect(gitPreflight({ ok: false, kind: 'not-found', command: 'git', searched: [] })).toEqual({ check: 'git', passed: false, reason: 'missing' })
    expect(gitPreflight({ ok: false, kind: 'timeout', timeoutMs: 1, stderr: '' })).toEqual({ check: 'git', passed: false, reason: 'error' })
  })
})

describe('update failure reasons', () => {
  it('maps every check failure', () => {
    expect(checkFailureReason('offline')).toBe('network')
    expect(checkFailureReason('rate-limited')).toBe('rate_limited')
    expect(checkFailureReason('malformed')).toBe('malformed')
    expect(checkFailureReason('unavailable')).toBe('other')
  })

  it('maps every download failure', () => {
    expect(downloadFailureReason('interrupted')).toBe('network')
    expect(downloadFailureReason('incomplete')).toBe('incomplete')
    expect(downloadFailureReason('unavailable')).toBe('other')
  })
})
