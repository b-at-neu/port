export type ArrowState = 'hidden' | 'disabled' | 'enabled'

export function stepMockup(index: number, delta: -1 | 1, count: number): number {
  return Math.min(Math.max(index + delta, 0), count - 1)
}

export function mockupArrows(index: number, count: number): { readonly previous: ArrowState; readonly next: ArrowState } {
  if (count <= 1) return { previous: 'hidden', next: 'hidden' }
  return { previous: index <= 0 ? 'disabled' : 'enabled', next: index >= count - 1 ? 'disabled' : 'enabled' }
}
