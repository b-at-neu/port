import { describe, expect, it } from 'vitest'
import { selectImageView } from '@/renderer/lib/markdown/image-view'
import type { ImageView } from '@/renderer/lib/markdown/image-view'

function loading(): ImageView {
  return { kind: 'loading' }
}
function imageView(dataUrl: string): ImageView {
  return { kind: 'image', dataUrl }
}
function fallback(): ImageView {
  return { kind: 'fallback' }
}

describe('selectImageView — loading state', () => {
  it('isPending → loading', () => {
    expect(selectImageView({ isPending: true, isError: false, result: undefined })).toEqual(loading())
  })

  it('isPending overrides isError', () => {
    expect(selectImageView({ isPending: true, isError: true, result: undefined })).toEqual(loading())
  })
})

describe('selectImageView — image state', () => {
  it('ok result → image with dataUrl', () => {
    expect(
      selectImageView({ isPending: false, isError: false, result: { ok: true, dataUrl: 'data:image/png;base64,abc', contentType: 'image/png', bytes: 3 } }),
    ).toEqual(imageView('data:image/png;base64,abc'))
  })
})

describe('selectImageView — fallback state', () => {
  it('isError → fallback', () => {
    expect(selectImageView({ isPending: false, isError: true, result: undefined })).toEqual(fallback())
  })

  it('missing result (undefined) → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: undefined })).toEqual(fallback())
  })

  it('{ ok: false, kind: "blocked" } → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: { ok: false, kind: 'blocked' } })).toEqual(fallback())
  })

  it('{ ok: false, kind: "not-found" } → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: { ok: false, kind: 'not-found' } })).toEqual(fallback())
  })

  it('{ ok: false, kind: "too-large" } → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: { ok: false, kind: 'too-large' } })).toEqual(fallback())
  })

  it('{ ok: false, kind: "not-image" } → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: { ok: false, kind: 'not-image' } })).toEqual(fallback())
  })

  it('{ ok: false, kind: "network" } → fallback', () => {
    expect(selectImageView({ isPending: false, isError: false, result: { ok: false, kind: 'network' } })).toEqual(fallback())
  })
})
