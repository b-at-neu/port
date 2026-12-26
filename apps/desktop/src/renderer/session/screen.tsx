import { useState } from 'react'
import { useSearch } from '@tanstack/react-router'
import { MessageSquare } from 'lucide-react'
import { toast } from 'sonner'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { Page } from '@/renderer/components/page'
import { ConversationList } from '@/renderer/components/conversation-list'
import type { ConversationReveal } from '@/renderer/components/conversation-list'
import { useIpcQuery } from '@/renderer/data/query'
import { useTranscript } from '@/renderer/data/transcript'
import type { SessionReady } from '@/renderer/data/transcript-model'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ROUTE_IDS } from '@/renderer/app/routes'
import type { SessionPaneTab } from '@/types/router'
import { SessionPane } from '@/renderer/session/pane/session-pane'
import type { ComposerAttachment } from '@/utils/hosting/attachments'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import { openNewSessionDialog } from '@/renderer/app/stores'
import { setDraft, clearDraftAttachments, useDraft, useDraftAttachments } from '@/renderer/session/drafts'
import { useCloseSession, useEditResend, useSendMessage } from '@/renderer/session/actions'
import { SessionHeader } from '@/renderer/session/header'
import { EndPanel } from '@/renderer/session/end-panel'
import { RestoreBanner } from '@/renderer/session/restore-banner'
import { CloseDialog } from '@/renderer/session/close-dialog'
import { NeedsYouSlot } from '@/renderer/session/needs-you-slot'
import { QueuedSends } from '@/renderer/session/queue/queued-sends'
import { modeLabel, nextMode } from '@/renderer/session/controls-model'
import { closeFlowOf, composerActions, composerState, isWorking, needsYouOf, oldestInteraction, repoLabelFor, sendErrorOf, sessionPageOf } from '@/renderer/session/model'
import { PromptInput } from '@/renderer/session/prompt-input'
import { EMPTY_TITLE, interruptNote, modeToast, NEW_SESSION_BUTTON, originDividerLabel, QUEUE_LABEL, RECONNECTING, SEND_LABEL, SESSIONS_UNREACHABLE, WINDOW_NOTE } from '@/renderer/session/copy'

const EMPTY_TRANSCRIPT: Pick<SessionReady, 'entries' | 'firstIndex' | 'live' | 'history'> = { entries: [], firstIndex: 0, live: null, history: { kind: 'none' } }

export function SessionScreen() {
  const search = useSearch({ from: ROUTE_IDS.session })
  const sessions = useIpcQuery('session.list')
  const repos = useIpcQuery('repos.list')
  const key = (search.key ?? null) as SessionKey | null
  const page = sessionPageOf(key, sessions)

  if (page.kind === 'ready') {
    return (
      <SessionLive
        key={page.snapshot.sessionKey}
        snapshot={page.snapshot}
        repoLabel={repoLabelFor(repos.data?.ok === true ? repos.data.repositories : undefined, page.snapshot)}
        paneTab={search.pane ?? 'activity'}
      />
    )
  }

  return (
    <Page
      variant="conversation"
      header={page.kind === 'loading' ? <ScreenHeader>{RECONNECTING}</ScreenHeader> : null}
      lead={<RestoreBanner />}
      state={page.kind}
      loading={
        <>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </>
      }
      errorMessage={SESSIONS_UNREACHABLE}
      onRetry={() => void sessions.refetch()}
      empty={
        <div className="flex flex-1 flex-col items-center justify-center">
          <EmptyState icon={MessageSquare} message={EMPTY_TITLE} className="py-0" data-slot="session-empty" action={{ label: NEW_SESSION_BUTTON, onClick: () => openNewSessionDialog() }} />
        </div>
      }
    >
      {null}
    </Page>
  )
}

function SessionLive({ snapshot, repoLabel, paneTab }: { readonly snapshot: HostedSessionSnapshot; readonly repoLabel: string; readonly paneTab: SessionPaneTab }) {
  const key = snapshot.sessionKey
  const transcript = useTranscript({ kind: 'session', sessionKey: key }).view
  const entries = transcript.status === 'ready' ? transcript : EMPTY_TRANSCRIPT
  const { send } = useSendMessage()
  const interrupt = useActionMutation('session.interrupt')
  const { close } = useCloseSession()
  const editResend = useEditResend()
  const controlsSet = useActionMutation('session.controlsSet')
  const [sendError, setSendError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [sessionGone, setSessionGone] = useState(false)
  const [reveal, setReveal] = useState<ConversationReveal | null>(null)

  const interaction = oldestInteraction(snapshot.pendingPermissions)?.interaction ?? null
  const composer = composerState(snapshot.phase, sessionGone, interaction)
  const draft = useDraft(key)
  const draftAttachments = useDraftAttachments(key)
  const actions = composerActions(snapshot.phase, draft.trim() !== '' || draftAttachments.length > 0)
  const closeFlow = closeFlowOf(snapshot)

  async function handleSend(text: string, attachments: readonly ComposerAttachment[]): Promise<void> {
    const trimmed = text.trim()
    if (trimmed === '' && attachments.length === 0) return
    setDraft(key, '')
    clearDraftAttachments(key)
    setSendError(null)
    const outcome = await send(key, trimmed, attachments)
    if (!outcome.ok) {
      setDraft(key, trimmed)
      if (outcome.error === 'unknown-session') setSessionGone(true)
      setSendError(sendErrorOf(outcome.error, snapshot.stage !== null))
    }
  }

  async function handleStop(): Promise<void> {
    const result = await interrupt.perform({ sessionKey: key })
    if (result === 'unreachable') return
    const note = interruptNote(result.ok ? result.queuedAfterInterrupt : null)
    if (note !== null) toast(note)
  }

  function handleCloseClick(): void {
    if (closeFlow === 'immediate') void close(key, 'keep')
    else setClosing(true)
  }

  async function handleShiftTab(): Promise<void> {
    const mode = nextMode(snapshot.controls.permissionMode)
    const result = await controlsSet.perform({ sessionKey: key, permissionMode: mode })
    if (result !== 'unreachable' && result.ok) toast(modeToast(modeLabel(mode)))
  }

  return (
    <Page
      variant="conversation"
      header={<SessionHeader snapshot={snapshot} repoLabel={repoLabel} onClose={handleCloseClick} />}
      lead={<RestoreBanner />}
      aside={<SessionPane snapshot={snapshot} tab={paneTab} entries={entries.entries} live={entries.live} firstIndex={entries.firstIndex} onReveal={(uuid) => setReveal((prev) => ({ uuid, nonce: (prev?.nonce ?? 0) + 1 }))} />}
    >
      {closeFlow !== 'immediate' ? <CloseDialog snapshot={snapshot} flow={closeFlow} open={closing} onOpenChange={setClosing} /> : null}
      {sendError !== null ? <ErrorBanner message={sendError} className="shrink-0 wrap-anywhere" /> : null}
      {entries.firstIndex > 0 ? <p className="text-meta text-muted-foreground">{WINDOW_NOTE}</p> : null}
      <ConversationList
        entries={entries.entries}
        baseIndex={entries.firstIndex}
        live={entries.live}
        focusIndex={null}
        reveal={reveal}
        working={isWorking(snapshot.phase)}
        history={entries.history}
        historyDividerLabel={originDividerLabel(snapshot.origin)}
        tail={<NeedsYouSlot snapshot={snapshot} />}
        tailKey={needsYouOf(snapshot)?.permission.permissionId ?? null}
        {...(snapshot.stage === null && snapshot.claudeSessionId !== null ? { onEditPrompt: (uuid: string, text: string) => editResend(key, uuid, text) } : {})}
      />
      {snapshot.phase === 'ended' && snapshot.end !== null ? (
        <EndPanel end={snapshot.end} onNewSession={() => openNewSessionDialog({ kind: 'path', path: snapshot.workspace.root ?? snapshot.workspace.folder })} />
      ) : null}
      <QueuedSends snapshot={snapshot} />
      <PromptInput
        sessionKey={key}
        repoId={snapshot.repoId}
        snapshot={snapshot}
        onSend={(text, attachments) => void handleSend(text, attachments)}
        onEscape={(event) => {
          if (isWorking(snapshot.phase)) {
            event.preventDefault()
            event.stopPropagation()
            void handleStop()
          }
        }}
        onShiftTab={snapshot.stage === null ? () => void handleShiftTab() : undefined}
        disabled={composer.disabled}
        placeholder={composer.placeholder}
        sendLabel={actions.send === null ? null : actions.send === 'send' ? SEND_LABEL : QUEUE_LABEL}
        stop={actions.stop === null ? undefined : { state: actions.stop, onStop: () => void handleStop() }}
      />
    </Page>
  )
}
