// The propose_skill card: the generated skill file with the evidence behind it, a feedback box and the operator's two decisions.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { CardPrimaryButton } from '@/renderer/session/card-primary'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { CardFrame } from '@/renderer/session/card-frame'
import { ANALYZE_CARD_SENDING, ANALYZE_FEEDBACK_PLACEHOLDER, SKILL_ADD, SKILL_COVERAGE_LABEL, SKILL_EVIDENCE_LABEL, SKILL_HEADING, SKILL_KEEP_EDITING } from '@/renderer/session/analyze-copy'
import type { SkillProposal } from '@/types/analyze'

interface SkillCardProps {
  readonly proposal: SkillProposal
  readonly sending: boolean
  readonly error: string | null
  readonly onAdd: () => void
  readonly onKeepEditing: (feedback: string) => void
}

export function SkillCard({ proposal, sending, error, onAdd, onKeepEditing }: SkillCardProps) {
  const [feedback, setFeedback] = useState('')
  return (
    <CardFrame
      slot="skill-card"
      heading={SKILL_HEADING}
      error={error}
      actions={
        <>
          <Button variant="outline" size="small" disabled={feedback.trim() === '' || sending} onClick={() => onKeepEditing(feedback.trim())}>
            {sending ? ANALYZE_CARD_SENDING : SKILL_KEEP_EDITING}
          </Button>
          <CardPrimaryButton disabled={sending} onClick={onAdd}>
            {SKILL_ADD}
          </CardPrimaryButton>
        </>
      }
    >
      <p className="font-mono text-small font-medium">
        {proposal.name} · {proposal.archetype}
      </p>
      <div className="flex flex-col gap-0.5 text-meta text-muted-foreground">
        <p className="font-medium">{SKILL_EVIDENCE_LABEL}</p>
        {proposal.evidence.map((item) => (
          <p key={item} className="font-mono">
            {item}
          </p>
        ))}
        <p className="mt-1 font-medium">{SKILL_COVERAGE_LABEL}</p>
        <p>{proposal.coverage}</p>
      </div>
      <div className="max-h-[50vh] overflow-y-auto rounded-md bg-muted p-3">
        <Markdown source={proposal.content} />
      </div>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={ANALYZE_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
    </CardFrame>
  )
}
