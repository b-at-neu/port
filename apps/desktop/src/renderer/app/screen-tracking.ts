import { SCREENS } from '@/utils/telemetry/properties'

type Screen = (typeof SCREENS)[number]

const REPOSITORY_PATH = /^\/settings\/repositories\/[^/]+/

/** The telemetry screen a pathname lands on, or null for a path that is not a screen. */
export function screenOf(pathname: string): Screen | null {
  if (REPOSITORY_PATH.test(pathname)) return 'repositories'
  const first = pathname.split('/')[1] ?? ''
  return SCREENS.find((screen) => screen === first) ?? null
}

/** Sends a screen only when navigation lands on a different one, so search-param changes send nothing. */
export function createScreenTracker(send: (screen: Screen) => void): (pathname: string) => void {
  let last: Screen | null = null
  return (pathname) => {
    const screen = screenOf(pathname)
    if (screen === null || screen === last) return
    last = screen
    send(screen)
  }
}
