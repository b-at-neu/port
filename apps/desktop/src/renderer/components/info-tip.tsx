// A field label followed by an info button whose tooltip says what the field means.
import { Info } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'

interface InfoTipProps {
  readonly label: string
  readonly tip: string
  readonly htmlFor?: string
}

export function InfoTip({ label, tip, htmlFor }: InfoTipProps) {
  return (
    <div className="flex items-center gap-1">
      <label htmlFor={htmlFor} className="text-small text-foreground-secondary">
        {label}
      </label>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={`About ${label}`} className="text-foreground-secondary">
            <Info aria-hidden="true" className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-72">{tip}</TooltipContent>
      </Tooltip>
    </div>
  )
}
