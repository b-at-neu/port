// Pure, no React, no DOM — maps the image.fetch query state to a view kind, table-tested.
import type { ActionOutput } from '@/types/ipc'

type ImageFetchResult = ActionOutput<'image.fetch'>

export type ImageView = { readonly kind: 'loading' } | { readonly kind: 'image'; readonly dataUrl: string } | { readonly kind: 'fallback' }

interface ImageViewInput {
  readonly isPending: boolean
  readonly isError: boolean
  readonly result: ImageFetchResult | undefined
}

export function selectImageView({ isPending, isError, result }: ImageViewInput): ImageView {
  if (isPending) return { kind: 'loading' }
  if (isError || result === undefined || !result.ok) return { kind: 'fallback' }
  return { kind: 'image', dataUrl: result.dataUrl }
}
