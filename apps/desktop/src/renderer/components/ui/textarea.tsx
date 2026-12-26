import type { ComponentProps } from 'react'
import { cn } from '@/renderer/lib/utils'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-16 w-full min-w-0 rounded-md border border-border bg-transparent px-3 py-2 text-body outline-none transition-colors placeholder:text-muted-foreground disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
