// A release-notes flow session whose first message carries the saved flow prompt record, as the prompt card shows it.
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import { composeFlowPromptRecord, withSavedPrompt } from '@/utils/flow/prompt'
import type { TranscriptEntry } from '@/utils/sessions/transcript'

export const RELEASE_NOTES_KEY = 'fixture-session-release-notes' as SessionKey

const PROMPT_EXCERPT = 'You draft the release notes for a release that is ready to publish.\n\nRead the repository\'s notes guide first, then the merged pull requests since the last release. Group what changed by what a reader notices, leave out internal changes, and send the draft through propose_release_notes.'

export function releaseNotesSnapshot(documents: HostedSessionSnapshot): HostedSessionSnapshot {
  return { ...documents, sessionKey: RELEASE_NOTES_KEY, claudeSessionId: `${RELEASE_NOTES_KEY}-claude`, title: 'Release notes: v0.3.0', pendingPermissions: [], flow: { name: 'release-notes', label: 'Release notes', subject: 'v0.3.0' } }
}

export function releaseNotesEntries(now: Date): readonly TranscriptEntry[] {
  const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000).toISOString()
  const text = (value: string) => ({ text: value, omittedChars: 0 })
  return [
    { type: 'user-text', uuid: 'fixture-release-notes-1', timestamp: at(60), text: text(withSavedPrompt('Draft the release notes for v0.3.0.', composeFlowPromptRecord('Release notes', PROMPT_EXCERPT))) },
    { type: 'assistant-text', uuid: 'fixture-release-notes-2', timestamp: at(50), text: text("I'll read the notes guide and the merged pull requests since v0.2.0.") },
  ]
}
