// The wrap_up card: the run's summary, a link to the analyze pull request and the findings to file as tickets.
import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { Checkbox } from '@/renderer/components/ui/checkbox'
import { Markdown } from '@/renderer/components/markdown'
import { CardFrame } from '@/renderer/session/card-frame'
import { ANALYZE_CARD_SENDING, WRAP_UP_FINISH, WRAP_UP_HEADING, WRAP_UP_NO_FINDINGS, WRAP_UP_OPEN_PR, WRAP_UP_SHOW_BODY, wrapUpFile } from '@/renderer/session/analyze-copy'
import type { WrapUpInput } from '@/types/analyze'

interface WrapUpCardProps {
  readonly input: WrapUpInput
  readonly sending: boolean
  readonly error: string | null
  readonly onAnswer: (picked: readonly string[]) => void
}

export function WrapUpCard({ input, sending, error, onAnswer }: WrapUpCardProps) {
  const [picked, setPicked] = useState<readonly string[]>([])
  const toggle = (id: string, on: boolean): void => setPicked((current) => (on ? [...current, id] : current.filter((candidate) => candidate !== id)))
  const pr = input.pr
  return (
    <CardFrame
      slot="wrap-up-card"
      heading={WRAP_UP_HEADING}
      error={error}
      actions={
        <>
          {picked.length > 0 ? (
            <Button variant="outline" size="small" disabled={sending} onClick={() => onAnswer([])}>
              {WRAP_UP_FINISH}
            </Button>
          ) : null}
          <PrimaryButton size="small" disabled={sending} onClick={() => onAnswer(picked)}>
            {sending ? ANALYZE_CARD_SENDING : picked.length > 0 ? wrapUpFile(picked.length) : WRAP_UP_FINISH}
          </PrimaryButton>
        </>
      }
    >
      <div className="max-h-[30vh] overflow-y-auto rounded-md bg-muted p-3">
        <Markdown source={input.summary} />
      </div>
      {pr !== null ? (
        <Button variant="ghost" size="small" className="self-start" onClick={() => window.open(pr.url, '_blank', 'noreferrer')}>
          <ExternalLink aria-hidden="true" className="size-3.5" />
          {WRAP_UP_OPEN_PR}
        </Button>
      ) : null}
      {input.findings.length === 0 ? <p className="text-small text-muted-foreground">{WRAP_UP_NO_FINDINGS}</p> : null}
      {input.findings.map((item) => (
        <div key={item.id} className="flex flex-col gap-1">
          <label className="flex items-start gap-2">
            <Checkbox checked={picked.includes(item.id)} disabled={sending} onCheckedChange={(state) => toggle(item.id, state === true)} className="mt-0.5" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-small font-medium">{item.title}</span>
              <span className="text-meta text-muted-foreground">
                {item.rule} · {item.paths.join(', ')}
              </span>
            </span>
          </label>
          <details className="ml-6 text-meta">
            <summary className="cursor-pointer text-muted-foreground">{WRAP_UP_SHOW_BODY}</summary>
            <div className="mt-1 max-h-[20vh] overflow-y-auto rounded-md bg-muted p-3">
              <Markdown source={item.body} />
            </div>
          </details>
        </div>
      ))}
    </CardFrame>
  )
}
