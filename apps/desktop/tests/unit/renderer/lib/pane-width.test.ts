import { describe, expect, it } from 'vitest'
import { PANE_DEFAULT_WIDTH, clampPaneWidth, keyStep, parsePaneWidth } from '@/renderer/lib/pane-width'

describe('clampPaneWidth', () => {
  it.each([
    { name: 'inside the bounds', requested: 450, containerWidth: 1200, pageMinWidth: 360, expected: 450 },
    { name: 'below the minimum', requested: 100, containerWidth: 1200, pageMinWidth: 360, expected: 320 },
    { name: 'above the maximum', requested: 900, containerWidth: 2000, pageMinWidth: 360, expected: 640 },
    { name: 'room-limited', requested: 600, containerWidth: 900, pageMinWidth: 360, expected: 540 },
    { name: 'room smaller than the minimum', requested: 500, containerWidth: 600, pageMinWidth: 360, expected: 320 },
    { name: 'non-finite request', requested: Number.NaN, containerWidth: 1200, pageMinWidth: 360, expected: PANE_DEFAULT_WIDTH },
    { name: 'fractional request rounds', requested: 400.6, containerWidth: 1200, pageMinWidth: 360, expected: 401 },
  ])('$name', (row) => {
    expect(clampPaneWidth({ requested: row.requested, containerWidth: row.containerWidth, pageMinWidth: row.pageMinWidth })).toBe(row.expected)
  })
})

describe('parsePaneWidth', () => {
  it.each([
    { name: 'null', raw: null, expected: PANE_DEFAULT_WIDTH },
    { name: 'malformed JSON', raw: '{nope', expected: PANE_DEFAULT_WIDTH },
    { name: 'a string', raw: '"500"', expected: PANE_DEFAULT_WIDTH },
    { name: 'below range', raw: '100', expected: PANE_DEFAULT_WIDTH },
    { name: 'above range', raw: '900', expected: PANE_DEFAULT_WIDTH },
    { name: 'in range', raw: '500', expected: 500 },
  ])('$name', ({ raw, expected }) => {
    expect(parsePaneWidth(raw)).toBe(expected)
  })
})

describe('keyStep', () => {
  const bounds = { containerWidth: 1600, pageMinWidth: 360 }
  it.each([
    { name: 'ArrowLeft widens', key: 'ArrowLeft', shift: false, current: 400, expected: 416 },
    { name: 'Shift+ArrowLeft widens by more', key: 'ArrowLeft', shift: true, current: 400, expected: 464 },
    { name: 'ArrowRight narrows', key: 'ArrowRight', shift: false, current: 400, expected: 384 },
    { name: 'Shift+ArrowRight narrows by more', key: 'ArrowRight', shift: true, current: 400, expected: 336 },
    { name: 'Home goes to the minimum', key: 'Home', shift: false, current: 400, expected: 320 },
    { name: 'End goes to the maximum', key: 'End', shift: false, current: 400, expected: 640 },
    { name: 'a step past the maximum clamps', key: 'ArrowLeft', shift: true, current: 620, expected: 640 },
    { name: 'a step past the minimum clamps', key: 'ArrowRight', shift: true, current: 330, expected: 320 },
    { name: 'an unrelated key', key: 'a', shift: false, current: 400, expected: null },
  ])('$name', ({ key, shift, current, expected }) => {
    expect(keyStep(key, shift, current, bounds)).toBe(expected)
  })
})
