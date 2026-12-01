// Pure sizing rules for the shared detail pane — constants, clamp, stored-value parse and keyboard steps.
export const PANE_DEFAULT_WIDTH = 400
export const PANE_MIN_WIDTH = 320
export const PANE_MAX_WIDTH = 640
export const PAGE_MIN_WIDTH = 360
export const KEY_STEP = 16
export const KEY_STEP_LARGE = 64

interface ClampInput {
  readonly requested: number
  readonly containerWidth: number
  readonly pageMinWidth: number
}

export function clampPaneWidth({ requested, containerWidth, pageMinWidth }: ClampInput): number {
  if (!Number.isFinite(requested)) return PANE_DEFAULT_WIDTH
  return Math.round(Math.max(PANE_MIN_WIDTH, Math.min(requested, PANE_MAX_WIDTH, containerWidth - pageMinWidth)))
}

export function parsePaneWidth(raw: string | null): number {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null')
    if (typeof parsed === 'number' && parsed >= PANE_MIN_WIDTH && parsed <= PANE_MAX_WIDTH) return parsed
    return PANE_DEFAULT_WIDTH
  } catch {
    return PANE_DEFAULT_WIDTH
  }
}

interface KeyBounds {
  readonly containerWidth: number
  readonly pageMinWidth: number
}

// ArrowLeft widens and ArrowRight narrows, because the handle is the pane's left edge.
export function keyStep(key: string, shift: boolean, current: number, bounds: KeyBounds): number | null {
  const step = shift ? KEY_STEP_LARGE : KEY_STEP
  const clamp = (requested: number): number => clampPaneWidth({ requested, ...bounds })
  switch (key) {
    case 'ArrowLeft':
      return clamp(current + step)
    case 'ArrowRight':
      return clamp(current - step)
    case 'Home':
      return clamp(PANE_MIN_WIDTH)
    case 'End':
      return clamp(PANE_MAX_WIDTH)
    default:
      return null
  }
}
