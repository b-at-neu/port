import { describe, expect, it } from 'vitest'
import { xvfbEnv } from '../../../scripts/display.mjs'

describe('xvfbEnv', () => {
  it('drops the Wayland variables from a Wayland session and keeps the rest', () => {
    const env = { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0', PATH: '/usr/bin' }
    expect(xvfbEnv(env)).toEqual({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0', PATH: '/usr/bin' })
  })

  it('only adds XDG_SESSION_TYPE to an env with no Wayland variables', () => {
    expect(xvfbEnv({ PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin', XDG_SESSION_TYPE: 'x11' })
  })

  it('leaves its input unmodified', () => {
    const env = { WAYLAND_DISPLAY: 'wayland-0' }
    xvfbEnv(env)
    expect(env).toEqual({ WAYLAND_DISPLAY: 'wayland-0' })
  })
})
