// The scope flow's reading and build cards: what the session understood and how it would build it, each answered before the ticket proposal.
import { useState, type ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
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
  MOCKUPS_APPROVE,
  MOCKUPS_FEEDBACK_PLACEHOLDER,
  MOCKUPS_HEADING,
  MOCKUPS_KEEP_EDITING,
  MOCKUPS_KEEP_EDITING_TIP,
  MOCKUPS_THEME_DARK,
  MOCKUPS_THEME_LIGHT,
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
  mockupCovers,
  mockupOpen,
  mockupsCount,
} from '@/renderer/session/copy'
import { MockupViewer } from '@/renderer/session/mockup-viewer'
import type { CardDecision } from '@/utils/flow/cards'
import type { MockupSet } from '@/utils/scope/mockups'
import type { BuildInput, ReadingInput } from '@/utils/scope/steps'

interface StepCardProps {
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

function CardShell({ slot, heading, aside, children }: { readonly slot: string; readonly heading: string; readonly aside?: string; readonly children: ReactNode }) {
  return (
    <div data-slot={slot} className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{heading}</h3>
        {aside === undefined ? null : <span className="text-small text-foreground-secondary">{aside}</span>}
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

function revising(feedback: string): boolean {
  return feedbackPrimary(feedback) === 'revise'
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
            <ChoiceButton primary={revising(feedback)} size="small" disabled={feedback === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback })}>
              {sending ? PROPOSAL_SENDING : READING_CORRECT}
            </ChoiceButton>
            <ChoiceButton primary={!revising(feedback)} size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
              {READING_APPROVE}
            </ChoiceButton>
          </>
        )}
      </FeedbackFooter>
    </CardShell>
  )
}

export function MockupCard({ input, sending, error, onDecide }: StepCardProps & { readonly input: MockupSet }) {
  const [selected, setSelected] = useState(0)
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [viewing, setViewing] = useState(false)
  const shown = input.mockups[selected] ?? input.mockups[0]
  if (shown === undefined) return null
  return (
    <CardShell slot="mockup-card" heading={MOCKUPS_HEADING} aside={mockupsCount(input.mockups.length)}>
      <Tabs value={theme} onValueChange={(value) => setTheme(value === 'dark' ? 'dark' : 'light')}>
        <TabsList className="self-start">
          <TabsTrigger value="light">{MOCKUPS_THEME_LIGHT}</TabsTrigger>
          <TabsTrigger value="dark">{MOCKUPS_THEME_DARK}</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        <button
          type="button"
          data-slot="mockup-preview"
          aria-label={mockupOpen(shown.label)}
          onClick={() => setViewing(true)}
          className="w-full max-w-[680px] cursor-zoom-in rounded-lg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img src={shown[theme].image} alt="" className="w-full rounded-lg border border-border" />
        </button>
        <div className="flex flex-col gap-0.5">
          <span className="text-body font-medium">{shown.label}</span>
          {shown.refs.length > 0 ? <span className="text-small text-foreground-secondary">{mockupCovers(shown.refs)}</span> : null}
        </div>
        {input.mockups.length > 1 ? (
          <div className="flex flex-wrap gap-2">
            {input.mockups.map((mockup, index) => (
              <button
                key={mockup.label}
                type="button"
                data-selected={index === selected}
                aria-label={mockupOpen(mockup.label)}
                onClick={() => {
                  setSelected(index)
                  setViewing(true)
                }}
                className="w-16 overflow-hidden rounded-md border border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected=true]:ring-2 data-[selected=true]:ring-ring"
              >
                <img src={mockup[theme].image} alt="" className="w-full" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <FeedbackFooter sending={sending} error={error} placeholder={MOCKUPS_FEEDBACK_PLACEHOLDER}>
        {(feedback) => (
          <>
            <ChoiceButton primary={revising(feedback)} size="small" disabled={feedback === '' || sending} title={feedback === '' ? MOCKUPS_KEEP_EDITING_TIP : undefined} onClick={() => onDecide({ kind: 'keep-editing', feedback })}>
              {sending ? PROPOSAL_SENDING : MOCKUPS_KEEP_EDITING}
            </ChoiceButton>
            <ChoiceButton primary={!revising(feedback)} size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
              {MOCKUPS_APPROVE}
            </ChoiceButton>
          </>
        )}
      </FeedbackFooter>
      <MockupViewer set={input} theme={theme} index={selected} open={viewing} onIndexChange={setSelected} onOpenChange={setViewing} />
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
            <ChoiceButton primary={revising(feedback)} size="small" disabled={feedback === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback })}>
              {sending ? PROPOSAL_SENDING : BUILD_KEEP_EDITING}
            </ChoiceButton>
            <ChoiceButton primary={!revising(feedback)} size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
              {input.major ? BUILD_APPROVE_MAJOR : BUILD_APPROVE_SKIP}
            </ChoiceButton>
          </>
        )}
      </FeedbackFooter>
    </CardShell>
  )
}
