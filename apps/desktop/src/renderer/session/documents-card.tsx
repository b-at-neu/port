// The propose_documents card: one tab per proposed document plus the pull request body, tier counts, a feedback textarea and the operator's two decisions.
import { useState } from 'react'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import {
  DOCUMENTS_FEEDBACK_PLACEHOLDER,
  DOCUMENTS_HEADING,
  DOCUMENTS_KEEP_EDITING,
  DOCUMENTS_PR_TAB,
  DOCUMENTS_SENDING,
  DOCUMENTS_TAB_LABELS,
  DOCUMENTS_WRITE,
  documentsAnswerFailed,
  documentsTierSummary,
} from '@/renderer/session/copy'
import type { ProposedDocument } from '@/types/analyze'
import { countTiers, previewTiers } from '@/utils/analyze/documents'

interface DocumentsCardProps {
  readonly documents: readonly ProposedDocument[]
  readonly report: string
  readonly sending: boolean
  readonly error: string | null
  readonly onWrite: () => void
  readonly onKeepEditing: (feedback: string) => void
}

const PR_TAB = 'pull-request'

export function DocumentsCard({ documents, report, sending, error, onWrite, onKeepEditing }: DocumentsCardProps) {
  const [feedback, setFeedback] = useState('')
  const revising = feedbackPrimary(feedback) === 'revise'
  const first = documents[0]?.kind ?? PR_TAB

  return (
    <div data-slot="documents-card" className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{DOCUMENTS_HEADING}</h3>
      </div>
      <Tabs defaultValue={first}>
        <TabsList className="h-auto max-w-full flex-wrap self-start">
          {documents.map((document) => (
            <TabsTrigger key={document.kind} value={document.kind} className="h-6">
              {DOCUMENTS_TAB_LABELS[document.kind]}
            </TabsTrigger>
          ))}
          <TabsTrigger value={PR_TAB} className="h-6">{DOCUMENTS_PR_TAB}</TabsTrigger>
        </TabsList>
        {documents.map((document) => (
          <TabsContent key={document.kind} value={document.kind} className="flex flex-col gap-2">
            <p className="text-meta text-muted-foreground">
              {document.path} · {documentsTierSummary(countTiers(document.content))}
            </p>
            <div className="max-h-[60vh] overflow-y-auto rounded-md bg-muted p-3">
              <Markdown source={previewTiers(document.content)} />
            </div>
          </TabsContent>
        ))}
        <TabsContent value={PR_TAB}>
          <div className="max-h-[60vh] overflow-y-auto rounded-md bg-muted p-3">
            <Markdown source={report} />
          </div>
        </TabsContent>
      </Tabs>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={DOCUMENTS_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{documentsAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChoiceButton primary={revising} size="small" disabled={feedback.trim() === '' || sending} onClick={() => onKeepEditing(feedback.trim())}>
          {sending ? DOCUMENTS_SENDING : DOCUMENTS_KEEP_EDITING}
        </ChoiceButton>
        <ChoiceButton primary={!revising} size="small" disabled={sending} onClick={onWrite}>
          {DOCUMENTS_WRITE}
        </ChoiceButton>
      </div>
    </div>
  )
}
