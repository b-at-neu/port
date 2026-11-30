import { describe, expect, it } from 'vitest'
import { INVOKE_CASES, LAYER_CASES, MEMBER_CASES, layerViolations, memberFlagged, restrictionApplies } from '../../../eslint/boundaries.mjs'
import { CASES, isParentImport } from '../../../eslint/no-parent-import.mjs'
import { COLOUR_PATTERNS, CSS_COLOUR_PATTERNS } from '../../../eslint/no-raw-colour.mjs'

describe('port/no-parent-import', () => {
  it.each(CASES)('isParentImport($file, $spec) is $flagged', ({ file, spec, flagged }) => {
    expect(isParentImport(file, spec)).toBe(flagged)
  })
})

describe('main layer rules', () => {
  it.each(LAYER_CASES)('$file importing $spec is allowed: $allowed', ({ file, spec, allowed }) => {
    expect(layerViolations(file, spec).length === 0).toBe(allowed)
  })
})

describe('main member rules', () => {
  it.each(MEMBER_CASES)('$rule on .$name is flagged: $flagged', ({ name, rule, flagged }) => {
    expect(memberFlagged(rule, name)).toBe(flagged)
  })
})

describe('renderer invoke rule', () => {
  it.each(INVOKE_CASES)('$file is restricted: $restricted', ({ file, restricted }) => {
    expect(restrictionApplies('invoke', file)).toBe(restricted)
  })
})

describe('port/no-raw-colour patterns', () => {
  it.each([...COLOUR_PATTERNS, ...CSS_COLOUR_PATTERNS])('$id rejects its bad example and accepts its good one', ({ source, flags, good, bad }) => {
    const re = new RegExp(source, flags)
    expect(re.test(bad)).toBe(true)
    expect(re.test(good)).toBe(false)
  })
})
