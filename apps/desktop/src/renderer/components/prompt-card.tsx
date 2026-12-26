// DESIGN §3 "Your messages" — a stage or flow session's first message, shown as a compact card with its instructions folded away.
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import type { PayloadView } from '@/types/components'

interface PromptCardProps {
  readonly eyebrow: string
  readonly title: string
  readonly instructionsLabel: string
  readonly instructions: PayloadView | null
  readonly source: string | null
}

export function PromptCard({ eyebrow, title, instructionsLabel, instructions, source }: PromptCardProps) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2 text-foreground" data-slot="prompt-card">
      <span className="mb-1 block text-meta font-medium text-muted-foreground">{eyebrow}</span>
      <p className="text-body font-medium wrap-anywhere">{title}</p>
      {instructions === null ? null : (
        <Collapsible>
          <CollapsibleTrigger className="-ml-2 mt-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-small text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-90" />
            {instructionsLabel}
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-1">
            {source === null ? null : <p className="mb-1 font-mono text-meta break-all text-muted-foreground">From {source}</p>}
            <pre className="wrap-anywhere font-sans text-body leading-[1.6] whitespace-pre-wrap">{instructions.text}</pre>
            {instructions.omittedChars > 0 ? <p className="mt-1 text-meta text-muted-foreground">{instructions.omittedChars} characters not shown</p> : null}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
