// An AskUserQuestion card taller than the window, on a session that would otherwise look like the documents one.
import type { HostedSessionSnapshot, PendingPermission, SessionKey } from '@/types/hosting'

export const LONG_QUESTION_KEY = 'fixture-session-question-long' as SessionKey

function question(header: string, text: string, multiSelect: boolean) {
  const options = ['Skeleton rows', 'Spinner overlay', 'Progress bar', 'Blank until ready'].map((label) => ({ label, description: `${label} while the table loads, matching the pattern used elsewhere in the app.` }))
  return { question: text, header, multiSelect, options }
}

/** One session with a four-question card, cloned from `documents` so everything but the pending interaction matches it. */
export function longQuestionSnapshot(documents: HostedSessionSnapshot): readonly HostedSessionSnapshot[] {
  const [permission] = documents.pendingPermissions
  if (permission === undefined) return []
  const pending: PendingPermission = {
    ...permission,
    permissionId: `${LONG_QUESTION_KEY}-permission`,
    toolName: 'AskUserQuestion',
    interaction: {
      kind: 'question',
      questions: [
        question('Initial load', 'How should the table look on first load?', false),
        question('Refresh', 'How should a refresh behave once rows are showing?', false),
        question('Errors', 'Which failure states should the table surface?', true),
        question('Empty', 'What should an empty result show?', false),
      ],
    },
  }
  return [{ ...documents, sessionKey: LONG_QUESTION_KEY, claudeSessionId: `${LONG_QUESTION_KEY}-claude`, title: "Choose the table's loading behaviour", pendingPermissions: [pending] }]
}
