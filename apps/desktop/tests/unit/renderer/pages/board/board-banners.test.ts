import { describe, expect, it } from 'vitest'
import { githubReadFailedCopy, githubUnavailableBanner } from '@/renderer/pages/board/copy'
import type { PipelineFailureKind } from '@/types/github'

describe('githubReadFailedCopy', () => {
  it.each<PipelineFailureKind>(['unauthenticated', 'forbidden'])('says the same as the banner for %s', (kind) => {
    expect(githubReadFailedCopy(kind, 'boom')).toBe(githubUnavailableBanner(kind, 'boom').message)
  })
})

describe('githubUnavailableBanner', () => {
  it.each<{ readonly kind: PipelineFailureKind; readonly expected: RegExp; readonly retry: boolean }>([
    { kind: 'app-not-installed', expected: /isn't installed on this repository, so dispatch is paused/, retry: false },
    { kind: 'service-unreachable', expected: /Nothing runs under your own login/, retry: true },
    { kind: 'unauthenticated', expected: /signed out, so dispatch is paused/, retry: false },
    { kind: 'forbidden', expected: /refused access.*boom\.$/, retry: false },
    { kind: 'network', expected: /Couldn't reach GitHub: boom\. Retrying automatically\./, retry: false },
  ])('$kind', ({ kind, expected, retry }) => {
    const banner = githubUnavailableBanner(kind, 'boom')

    expect(banner.message).toMatch(expected)
    expect(banner.retry).toBe(retry)
  })
})
