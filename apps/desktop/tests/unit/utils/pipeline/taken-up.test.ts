import { describe, expect, it } from 'vitest'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { takenUpReason } from '@/utils/pipeline/taken-up'

const vocabulary = resolveDisplayVocabulary({ tracker: 'github' })

describe('takenUpReason', () => {
  it.each([
    [[], false, null],
    [['bug'], false, null],
    [['port'], false, 'port-marker'],
    [['Planning'], false, 'pipeline-label'],
    [['needs you'], false, 'pipeline-label'],
    [['port', 'planning'], false, 'port-marker'],
    [[], true, 'pipeline-record'],
    [['port', 'planning'], true, 'pipeline-record'],
  ] as const)('labels %j, tracked %s gives %s', (labels, tracked, expected) => {
    expect(takenUpReason({ labels, vocabulary, tracked })).toBe(expected)
  })
})
