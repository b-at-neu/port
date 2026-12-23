// Image node renderer — fetches via IPC and shows a skeleton, the decoded image, or an alt-link fallback.
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import { selectImageView } from '@/renderer/lib/markdown/image-view'

interface MarkdownImageProps {
  readonly alt: string
  readonly src: string
  /** Wrapping-link target for `[![alt](img)](href)`; falls back to `src` for the click target. */
  readonly href: string | null
  /** True when the image is the sole child of its paragraph — renders as a block. */
  readonly block: boolean
}

export function MarkdownImage({ alt, src, href, block }: MarkdownImageProps) {
  const { isPending, isError, data } = useIpcQuery('image.fetch', { url: src })
  const view = selectImageView({ isPending, isError, result: data })
  const target = href ?? src

  if (view.kind === 'loading') {
    return block ? (
      <Skeleton className="h-20 w-full rounded-md" />
    ) : (
      <Skeleton className="inline-block h-4 w-16 align-middle rounded" />
    )
  }

  if (view.kind === 'image') {
    return (
      <a href={target} target="_blank" rel="noreferrer" className="cursor-pointer">
        <img
          src={view.dataUrl}
          alt={alt}
          className="max-w-full max-h-80 object-contain rounded-md border border-border"
        />
      </a>
    )
  }

  // Fallback: render alt text (or src when empty) as a link to the original URL.
  const label = alt !== '' ? alt : src
  return (
    <a href={target} target="_blank" rel="noreferrer" className="text-primary-text underline-offset-2 hover:underline">
      {label}
    </a>
  )
}
