import { describe, expect, it, vi } from 'vitest'
import { presentWindow, windowPresentation } from '@/main/app/shell/presentation'

type ModeKind = 'off' | 'ignored' | 'invalid' | 'on'

function makeWindow() {
  return {
    show: vi.fn(),
    showInactive: vi.fn(),
    setOpacity: vi.fn(),
    setSkipTaskbar: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
  }
}

describe('windowPresentation', () => {
  it.each([
    ['fixture on, win32 → invisible, no accessory', 'on' as ModeKind, 'off' as ModeKind, 'win32' as NodeJS.Platform, 'invisible', null],
    ['fixture on, darwin → inactive, accessory', 'on' as ModeKind, 'off' as ModeKind, 'darwin' as NodeJS.Platform, 'inactive', 'accessory'],
    ['fixture on, linux → inactive, no accessory', 'on' as ModeKind, 'off' as ModeKind, 'linux' as NodeJS.Platform, 'inactive', null],
    ['e2e on, win32 → invisible, no accessory', 'off' as ModeKind, 'on' as ModeKind, 'win32' as NodeJS.Platform, 'invisible', null],
    ['e2e on, darwin → inactive, no accessory', 'off' as ModeKind, 'on' as ModeKind, 'darwin' as NodeJS.Platform, 'inactive', null],
    ['e2e on, linux → inactive, no accessory', 'off' as ModeKind, 'on' as ModeKind, 'linux' as NodeJS.Platform, 'inactive', null],
  ])('%s', (_name, fixture, e2e, platform, expectedShow, expectedActivationPolicy) => {
    const result = windowPresentation({ fixture, e2e, platform })
    expect(result.show).toBe(expectedShow)
    expect(result.backgroundThrottling).toBe(false)
    expect(result.activationPolicy).toBe(expectedActivationPolicy)
  })

  it('all off → focus, backgroundThrottling true, no activationPolicy', () => {
    const result = windowPresentation({ fixture: 'off', e2e: 'off', platform: 'darwin' })
    expect(result.show).toBe('focus')
    expect(result.backgroundThrottling).toBe(true)
    expect(result.activationPolicy).toBeNull()
  })
})

describe('presentWindow', () => {
  it('invisible → setOpacity(0), setSkipTaskbar(true), setIgnoreMouseEvents(true), showInactive()', () => {
    const w = makeWindow()
    presentWindow(w, { show: 'invisible', backgroundThrottling: false, activationPolicy: null })
    expect(w.setOpacity).toHaveBeenCalledWith(0)
    expect(w.setSkipTaskbar).toHaveBeenCalledWith(true)
    expect(w.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(w.showInactive).toHaveBeenCalledOnce()
    expect(w.show).not.toHaveBeenCalled()
  })

  it('inactive → showInactive() only', () => {
    const w = makeWindow()
    presentWindow(w, { show: 'inactive', backgroundThrottling: false, activationPolicy: null })
    expect(w.showInactive).toHaveBeenCalledOnce()
    expect(w.show).not.toHaveBeenCalled()
    expect(w.setOpacity).not.toHaveBeenCalled()
    expect(w.setSkipTaskbar).not.toHaveBeenCalled()
    expect(w.setIgnoreMouseEvents).not.toHaveBeenCalled()
  })

  it('focus → show() only', () => {
    const w = makeWindow()
    presentWindow(w, { show: 'focus', backgroundThrottling: true, activationPolicy: null })
    expect(w.show).toHaveBeenCalledOnce()
    expect(w.showInactive).not.toHaveBeenCalled()
    expect(w.setOpacity).not.toHaveBeenCalled()
    expect(w.setSkipTaskbar).not.toHaveBeenCalled()
    expect(w.setIgnoreMouseEvents).not.toHaveBeenCalled()
  })
})
