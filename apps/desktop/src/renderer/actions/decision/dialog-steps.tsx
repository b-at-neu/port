import { useState } from 'react'
import { pickList, picksProblem, reviseNoteProblem } from '@/utils/actions/decide'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { DialogFooter, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { Textarea } from '@/renderer/components/ui/textarea'
import { useDecideItem } from '@/renderer/actions/decide-item'
import type { RebaseDecision, UnblockRoute } from '@/types/actions'
import type { DecisionTarget } from '@/types/decision'
import { closeDecisionDialog } from '@/renderer/actions/decision/controller'
import { dialogTitle, picksHint, rebaseLegend, rebaseOptionLabel, reviseConsequence, reviseNoteHint, UNBLOCK_NOTE_LABEL, UNBLOCK_OPTIONS_HEADING, unblockCapNote, unblockConsequence, unblockReasonLine, unblockRevisionWarning, unblockRouteLines } from '@/renderer/actions/decision/copy'

type Picks = Readonly<Record<string, string>>

function RebaseDecisionFields({ decisions, picks, onPick }: { readonly decisions: readonly RebaseDecision[]; readonly picks: Picks; readonly onPick: (id: string, letter: string) => void }) {
  if (decisions.length === 0) return null
  return (
    <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto p-1">
      {decisions.map((decision) => (
        <fieldset key={decision.id} className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
          <legend className="text-small font-medium">{rebaseLegend(decision)}</legend>
          {decision.summary !== null ? <p className="text-small text-muted-foreground">{decision.summary}</p> : null}
          {decision.options.map((option) => (
            <label key={option.letter} className="flex items-center gap-2 text-small">
              <input
                type="radio"
                name={decision.id}
                value={option.letter}
                checked={picks[decision.id] === option.letter}
                onChange={() => onPick(decision.id, option.letter)}
                className="size-4 shrink-0 accent-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="min-w-0">{rebaseOptionLabel(option)}</span>
              {decision.recommended === option.letter ? <span className="text-meta text-muted-foreground">Recommended</span> : null}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  )
}

function NoteHint({ problem }: { readonly problem: ReturnType<typeof reviseNoteProblem> }) {
  const hint = problem === 'too-long' || problem === 'only-sha' ? reviseNoteHint(problem) : null
  return hint === null ? null : <p className="text-meta text-muted-foreground">{hint}</p>
}

export function ConfirmUnblockStep({ target }: { readonly target: Extract<DecisionTarget, { readonly decision: 'unblock' }> }) {
  const { repoId, number, expected, context } = target
  const { decisions } = context
  const [picks, setPicks] = useState<Picks>(() => Object.fromEntries(decisions.flatMap((d) => (d.recommended === null ? [] : [[d.id, d.recommended]]))))
  const decide = useDecideItem({})
  const capNote = unblockCapNote(context)
  const hint = picksHint(decisions, picks)
  const picksInvalid = decisions.length > 0 && picksProblem(decisions, pickList(decisions, picks)) !== null

  const [note, setNote] = useState('')
  const offersNote = context.target === 'pull-request' && decisions.length === 0 && context.headRefOid !== null && context.routes.includes('revision')
  const noteProblem = offersNote && context.headRefOid !== null ? reviseNoteProblem(note, context.headRefOid) : null
  const noteInvalid = noteProblem !== null && noteProblem !== 'empty'
  const warning = decisions.length === 0 ? unblockRevisionWarning(context) : null

  const showRouteLines = decisions.length === 0 && (context.target === 'pull-request' || context.routes.includes('plan'))

  function submit(route: UnblockRoute): void {
    const chosen = decisions.length === 0 ? null : pickList(decisions, picks)
    if (chosen !== null && picksProblem(decisions, chosen) !== null) return
    const instruction = route === 'revision' && offersNote && note.trim() !== '' ? note : null
    closeDecisionDialog()
    void decide.perform({ repoId, number, expected, decision: 'unblock', route, note: instruction, skipComment: false, picks: chosen })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{dialogTitle('unblock', number, context.target)}</DialogTitle>
      </DialogHeader>
      <p className="text-small text-muted-foreground">{unblockReasonLine(context)}</p>
      <RebaseDecisionFields decisions={decisions} picks={picks} onPick={(id, letter) => setPicks((current) => ({ ...current, [id]: letter }))} />
      <p className="text-small text-muted-foreground">{unblockConsequence(context)}</p>
      {showRouteLines ? (
        <>
          <p className="text-small font-medium">{UNBLOCK_OPTIONS_HEADING}</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-muted-foreground">
            {unblockRouteLines(context).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
      {warning !== null ? <p className="text-small text-attention-pill-foreground">{warning}</p> : null}
      {offersNote ? (
        <label className="flex flex-col gap-1">
          <span className="text-small text-muted-foreground">{UNBLOCK_NOTE_LABEL}</span>
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
        </label>
      ) : null}
      {offersNote ? <NoteHint problem={noteProblem} /> : null}
      {capNote !== null ? <p className="text-small text-attention-pill-foreground">{capNote}</p> : null}
      {hint !== null ? <p className="text-meta text-muted-foreground">{hint}</p> : null}
      <DialogFooter>
        <Button variant="outline" onClick={closeDecisionDialog}>
          Cancel
        </Button>
        {context.target === 'issue' && context.routes.includes('plan') ? (
          <>
            <Button variant="outline" onClick={() => submit('implementation')}>
              Send to implementation
            </Button>
            <PrimaryButton onClick={() => submit('plan')}>Send to planning</PrimaryButton>
          </>
        ) : context.target === 'issue' ? (
          <PrimaryButton onClick={() => submit('implementation')}>Send to implementation</PrimaryButton>
        ) : (
          <>
            {context.routes.includes('refresh') ? (
              <Button variant="outline" onClick={() => submit('refresh')}>
                Refresh branch
              </Button>
            ) : null}
            {context.routes.includes('review') ? (
              <Button variant="outline" onClick={() => submit('review')}>
                Send to review
              </Button>
            ) : null}
            <PrimaryButton onClick={() => submit('revision')} disabled={picksInvalid || noteInvalid}>
              Send to revision
            </PrimaryButton>
          </>
        )}
      </DialogFooter>
    </>
  )
}

export function ConfirmReviseStep({ target }: { readonly target: Extract<DecisionTarget, { readonly decision: 'revise' }> }) {
  const { repoId, number, expected, context } = target
  const [text, setText] = useState('')
  const decide = useDecideItem({})
  const problem = reviseNoteProblem(text, context.headRefOid)
  const hint = reviseNoteHint(problem)

  function submit(): void {
    if (problem !== null) return
    closeDecisionDialog()
    void decide.perform({ repoId, number, expected, decision: 'revise', route: null, note: text, skipComment: false, picks: null })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{dialogTitle('revise', number)}</DialogTitle>
      </DialogHeader>
      <p className="text-small text-muted-foreground">{reviseConsequence(context)}</p>
      <label className="flex flex-col gap-1">
        <span className="text-small text-muted-foreground">What should change?</span>
        <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={4} />
      </label>
      {hint !== null ? <p className="text-meta text-muted-foreground">{hint}</p> : null}
      <DialogFooter>
        <Button variant="outline" onClick={closeDecisionDialog}>
          Cancel
        </Button>
        <PrimaryButton onClick={submit} disabled={problem !== null}>
          Send back to revision
        </PrimaryButton>
      </DialogFooter>
    </>
  )
}
