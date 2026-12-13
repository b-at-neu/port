// Session writes as shared hooks, plus the cross-screen entry points the sidebar, palette and keyboard map call directly.
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { openBoard, openSession, sessionKeyOnScreen } from '@/renderer/app/navigation'
import { shellPrefs } from '@/renderer/app/prefs'
import { closeLandingOf } from '@/renderer/session/model'
import { isReadyRepo } from '@/utils/repos'
import type { ActionOutput } from '@/types/ipc'
import { ipcQueryOptions } from '@/renderer/data/query'
import { forgetTranscript } from '@/renderer/data/transcript'
import { perform } from '@/renderer/data/perform'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { RepoId } from '@/utils/repos'
import type { HostedSessionSnapshot, SessionKey, SessionMarks, SessionStartResult, WorktreeChoice } from '@/types/hosting'
import { orderSessions } from '@/utils/shell/session-order'
import type { ComposerAttachment } from '@/utils/hosting/attachments'
import type { FolderId } from '@/types/workspace'
import { CLOSE_PENDING, EDIT_SEND_FAILED, folderMissingToast, repoUnavailableToast } from '@/renderer/session/copy'
import { clearDraft, clearDraftAttachments, setDraft } from '@/renderer/session/drafts'
import { closeToast, editResendError, sendOutcome, startOutcome } from '@/renderer/session/outcomes'
import type { SendOutcome, StartInFolderOutcome } from '@/renderer/session/outcomes'

let queryClient: QueryClient | null = null

/** Called once from `main.ts`'s boot, the same seam `currentRepositories` there already uses. */
export function setSessionsQueryClient(client: QueryClient): void {
  queryClient = client
}

function sessionListKey() {
  return ipcQueryOptions('session.list').queryKey
}

function sessionMarksKey() {
  return ipcQueryOptions('session.marks').queryKey
}

/** Adopts a snapshot into the `session:list` cache — the restore banner's own resumes use this too. */
export function adoptSession(snapshot: HostedSessionSnapshot): void {
  if (queryClient === null) return
  const key = sessionListKey()
  const existing = queryClient.getQueryData<readonly HostedSessionSnapshot[]>(key)
  if (existing === undefined) {
    void queryClient.invalidateQueries({ queryKey: key })
    return
  }
  const found = existing.some((entry) => entry.sessionKey === snapshot.sessionKey)
  queryClient.setQueryData(key, found ? existing.map((entry) => (entry.sessionKey === snapshot.sessionKey ? snapshot : entry)) : [...existing, snapshot])
}

/** Drops a closed session from every cache and draft that remembers it. */
export function forgetSession(client: QueryClient, key: SessionKey): void {
  const listKey = sessionListKey()
  const existing = client.getQueryData<readonly HostedSessionSnapshot[]>(listKey)
  if (existing !== undefined) {
    client.setQueryData(
      listKey,
      existing.filter((entry) => entry.sessionKey !== key),
    )
  }
  forgetTranscript(client, { kind: 'session', sessionKey: key })
  clearDraft(key)
  clearDraftAttachments(key)
}

export function liveSessionKeys(): readonly SessionKey[] {
  const sessions = queryClient?.getQueryData<readonly HostedSessionSnapshot[]>(sessionListKey()) ?? []
  const marks = queryClient?.getQueryData<SessionMarks>(sessionMarksKey())
  return orderSessions(sessions, marks).map((snapshot) => snapshot.sessionKey)
}

/** Adopts a started session and opens it, or opens the one that already holds the transcript. */
export function afterStart(result: SessionStartResult): void {
  if (result.ok) {
    adoptSession(result.snapshot)
    openSession(result.snapshot.sessionKey)
    return
  }
  if (result.kind === 'already-open') openSession(result.sessionKey)
}

/** The sidebar's own session row click, and the keyboard map's jump/next. */
export function selectSession(key: SessionKey): void {
  openSession(key)
}

export function useSendMessage() {
  const { perform: run, pending } = useActionMutation('session.send')
  async function send(key: SessionKey, text: string, attachments: readonly ComposerAttachment[] = []): Promise<SendOutcome> {
    return sendOutcome(await run({ sessionKey: key, text, attachments }))
  }
  return { send, pending }
}

/** The New session dialog's own start — the caller keeps the dialog open on a failed outcome so it can show the inline banner. */
export function useStartInFolder() {
  const { perform: run, pending } = useActionMutation('session.start')
  async function start(folderId: FolderId, worktree: boolean): Promise<StartInFolderOutcome> {
    const result = await run({ target: { kind: 'folder', folderId, worktree }, mode: { kind: 'fresh' } })
    const outcome = startOutcome(result)
    if (outcome.kind === 'started' && result !== 'unreachable') afterStart(result)
    return outcome
  }
  return { start, pending }
}

/** The prompt editor's send: resolves to the editor's error message, or `null` once the forked session has opened. */
export function useEditResend() {
  const { perform: run } = useActionMutation('session.editResend')
  return async function editResend(sourceKey: SessionKey, messageUuid: string, text: string): Promise<string | null> {
    const result = await run({ sessionKey: sourceKey, messageUuid, text })
    if (result !== 'unreachable' && result.ok) {
      afterStart(result)
      if (!result.sent.ok) {
        setDraft(result.snapshot.sessionKey, text)
        toast(EDIT_SEND_FAILED)
      }
    }
    return editResendError(result, sourceKey)
  }
}

export function isStageSession(key: SessionKey): boolean {
  const sessions = queryClient?.getQueryData<readonly HostedSessionSnapshot[]>(sessionListKey()) ?? []
  const snapshot = sessions.find((entry) => entry.sessionKey === key)
  return snapshot !== undefined && snapshot.stage !== null
}

/** Moves a user who is looking at the closed session to a Board; any other page stays put. */
function leaveClosedSession(client: QueryClient, key: SessionKey): void {
  const sessions = client.getQueryData<readonly HostedSessionSnapshot[]>(sessionListKey()) ?? []
  const repos = client.getQueryData<ActionOutput<'repos.list'>>(ipcQueryOptions('repos.list').queryKey)
  const landing = closeLandingOf({
    closedKey: key,
    onScreenKey: sessionKeyOnScreen(),
    closedRepo: sessions.find((entry) => entry.sessionKey === key)?.repoId ?? null,
    lastRepo: shellPrefs().lastRepo,
    readyRepoIds: repos?.ok === true ? repos.repositories.filter(isReadyRepo).map((entry) => entry.id) : [],
  })
  if (landing !== null) openBoard(landing.repo)
}

/** Ends the session if it is live, then forgets it, with the given worktree choice; local state is cleared only on `ok`. */
export function useCloseSession() {
  const client = useQueryClient()
  const { perform: run } = useActionMutation('session.close', {
    toast: { pending: CLOSE_PENDING, result: (result, input) => closeToast(result, input.worktree, isStageSession(input.sessionKey)) },
  })
  async function close(key: SessionKey, choice: WorktreeChoice) {
    const result = await run({ sessionKey: key, worktree: choice })
    if (result !== 'unreachable' && result.ok) {
      leaveClosedSession(client, key)
      forgetSession(client, key)
    }
    return result
  }
  return { close }
}

/** History's Resume and Fork. */
export async function startFromTranscript(repoId: RepoId, sessionId: string, kind: 'resume' | 'fork'): Promise<void> {
  if (queryClient === null) return
  const result = await perform({ name: 'session.start', input: { target: { kind: 'transcript' }, mode: { kind, sessionId } } }, { client: queryClient })
  if (result === 'unreachable') return
  if (!result.ok && result.kind === 'folder-missing') {
    toast(folderMissingToast(result.path))
    return
  }
  if (!result.ok && result.kind === 'repo-unavailable') {
    toast(repoUnavailableToast(result.reason))
    return
  }
  afterStart(result)
}
