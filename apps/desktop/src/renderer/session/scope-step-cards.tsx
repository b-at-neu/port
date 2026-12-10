// The scope flow's reading and build cards: what the session understood and how it would build it, each answered before the ticket proposal.
import { useState, type ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import {
  BUILD_APPROVE_MAJOR,
  BUILD_APPROVE_SKIP,
  BUILD_COMPONENTS,
  BUILD_DATA_FLOW,
  BUILD_FEEDBACK_PLACEHOLDER,
  BUILD_HEADING_MAJOR,
  BUILD_HEADING_SKIP,
  BUILD_KEEP_EDITING,
  BUILD_OVERRULE_MAJOR,
  BUILD_OVERRULE_SKIP,
  BUILD_TRADE_OFFS,
  PROPOSAL_SENDING,
  READING_AFFECTED,
  READING_APPROVE,
  READING_CORRECT,
  READING_FEEDBACK_PLACEHOLDER,
  READING_HEADING,
  READING_PURPOSE,
  READING_TOUCHES,
  READING_UNCLEAR,
  buildCall,
  cardAnswerFailed,
} from '@/renderer/session/copy'
import type { CardDecision } from '@/utils/flow/cards'
import type { BuildInput, ReadingInput } from '@/utils/scope/steps'

interface StepCardProps {
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

function CardShell({ slot, heading, children }: { readonly slot: string; readonly heading: string; readonly children: ReactNode }) {
  return (
    <div data-slot={slot} className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2" />
        <h3 className="text-body font-semibold">{heading}</h3>
      </div>
      {children}
    </div>
  )
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h4 className="text-meta font-semibold text-foreground-secondary">{title}</h4>
      {children}
    </section>
  )
}

function Bullets({ items }: { readonly items: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-0.5 pl-4 text-small">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

interface FeedbackFooterProps {
  readonly sending: boolean
  readonly error: string | null
  readonly placeholder: string
  readonly children: (feedback: string) => ReactNode
}

function FeedbackFooter({ sending, error, placeholder, children }: FeedbackFooterProps) {
  const [feedback, setFeedback] = useState('')
  return (
    <>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={placeholder} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{cardAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">{children(feedback.trim())}</div>
    </>
  )
}

export function ReadingCard({ input, sending, error, onDecide }: StepCardProps & { readonly input: ReadingInput }) {
  return (
    <CardShell slot="reading-card" heading={READING_HEADING}>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        <p className="text-small">{input.idea}</p>
        <Section title={READING_PURPOSE}>
          <p className="text-small">{input.purpose}</p>
        </Section>
        <Section title={READING_AFFECTED}>
          <p className="text-small">{input.affected}</p>
        </Section>
        <Section title={READING_TOUCHES}>
          <Bullets items={input.touches} />
        </Section>
        {input.ambiguities.length > 0 ? (
          <Section title={READING_UNCLEAR}>
            <Bullets items={input.ambiguities} />
          </Section>
        ) : null}
      </div>
      <FeedbackFooter sending={sending} error={error} placeholder={READING_FEEDBACK_PLACEHOLDER}>
        {(feedback) => (
          <>
            <Button variant="outline" size="small" disabled={feedback === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback })}>
              {sending ? PROPOSAL_SENDING : READING_CORRECT}
            </Button>
            <Button size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
              {READING_APPROVE}
            </Button>
          </>
        )}
      </FeedbackFooter>
    </CardShell>
  )
}

export function BuildCard({ input, sending, error, onDecide }: StepCardProps & { readonly input: BuildInput }) {
  return (
    <CardShell slot="build-card" heading={input.major ? BUILD_HEADING_MAJOR : BUILD_HEADING_SKIP}>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        <p className="text-small">{buildCall(input.major, input.why)}</p>
        {input.components === undefined ? null : (
          <Section title={BUILD_COMPONENTS}>
            <ul className="flex flex-col gap-1">
              {input.components.map((component) => (
                <li key={component.name} className="rounded-md bg-muted p-2 text-small">
                  <span className="font-medium">{component.name}</span> <span className="text-foreground-secondary">{component.role}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {input.dataFlow === undefined ? null : (
          <Section title={BUILD_DATA_FLOW}>
            <Markdown source={input.dataFlow} />
          </Section>
        )}
        {input.tradeOffs === undefined ? null : (
          <Section title={BUILD_TRADE_OFFS}>
            <ul className="flex flex-col gap-1">
              {input.tradeOffs.map((tradeOff) => (
                <li key={tradeOff.choice} className="rounded-md bg-muted p-2 text-small">
                  <span className="font-medium">{tradeOff.choice}</span> <span className="text-foreground-secondary">{tradeOff.because}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      <FeedbackFooter sending={sending} error={error} placeholder={BUILD_FEEDBACK_PLACEHOLDER}>
        {(feedback) => (
          <>
            <Button variant="outline" size="small" disabled={sending} onClick={() => onDecide({ kind: 'overrule' })}>
              {input.major ? BUILD_OVERRULE_MAJOR : BUILD_OVERRULE_SKIP}
            </Button>
            <Button variant="outline" size="small" disabled={feedback === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback })}>
              {sending ? PROPOSAL_SENDING : BUILD_KEEP_EDITING}
            </Button>
            <Button size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
              {input.major ? BUILD_APPROVE_MAJOR : BUILD_APPROVE_SKIP}
            </Button>
          </>
        )}
      </FeedbackFooter>
    </CardShell>
  )
}
