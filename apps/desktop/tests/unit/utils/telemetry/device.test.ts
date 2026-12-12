import { describe, expect, it } from 'vitest'
import { deviceProperties, type HostFacts } from '@/utils/telemetry/device'

const HOST: HostFacts = { appVersion: '1.2.3', platform: 'linux', systemVersion: '6.8.0-44-generic', arch: 'x64', electronVersion: '33.0.0', releaseBuild: false }

describe('deviceProperties', () => {
  it.each([
    { platform: 'darwin', systemVersion: '14.4.1', family: 'macos', version: '14.4.1' },
    { platform: 'win32', systemVersion: '10.0.22631', family: 'windows', version: '10.0.22631' },
    { platform: 'linux', systemVersion: '6.8.0-44-generic', family: 'linux', version: '6.8.0' },
  ])('maps $platform $systemVersion', ({ platform, systemVersion, family, version }) => {
    const device = deviceProperties({ ...HOST, platform, systemVersion })
    expect(device?.os_family).toBe(family)
    expect(device?.os_version).toBe(version)
  })

  it.each([
    { name: 'an unknown platform', facts: { platform: 'freebsd' } },
    { name: 'a non-numeric system version', facts: { systemVersion: 'unknown' } },
    { name: 'a malformed app version', facts: { appVersion: 'dev' } },
  ])('returns null for $name', ({ facts }) => {
    expect(deviceProperties({ ...HOST, ...facts })).toBeNull()
  })

  it.each([
    { releaseBuild: true, channel: 'release' },
    { releaseBuild: false, channel: 'dev' },
  ])('maps releaseBuild $releaseBuild to $channel', ({ releaseBuild, channel }) => {
    expect(deviceProperties({ ...HOST, releaseBuild })?.channel).toBe(channel)
  })

  it('maps an unlisted architecture to other', () => {
    expect(deviceProperties({ ...HOST, arch: 'riscv64' })?.cpu_arch).toBe('other')
  })
})
