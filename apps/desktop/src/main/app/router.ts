import type { z } from 'zod'
import { appInfo } from '@/main/features/app/actions/info'
import { reposList } from '@/main/features/repos/actions/list'
import { reposAdd } from '@/main/features/repos/actions/add'
import { reposOpenConfig } from '@/main/features/repos/actions/open-config'
import { reposRemove } from '@/main/features/repos/actions/remove'
import { reposAdopt } from '@/main/features/repos/actions/adopt'
import { reposInspectAdoption } from '@/main/features/repos/actions/inspect-adoption'
import { reposCreateLabels } from '@/main/features/repos/actions/create-labels'
import { reposProposeChecks } from '@/main/features/repos/actions/propose-checks'
import { reposUpgrade } from '@/main/features/repos/actions/upgrade'
import { reposUpgradePlan } from '@/main/features/repos/actions/upgrade-plan'
import { worktreesReport } from '@/main/features/worktrees/actions/report'
import { worktreesCount } from '@/main/features/worktrees/actions/count'
import { worktreesReclaim } from '@/main/features/worktrees/actions/reclaim'
import { worktreesPurge } from '@/main/features/worktrees/actions/purge'
import { worktreesDiscardLeftover } from '@/main/features/worktrees/actions/discard-leftover'
import { worktreesChanges } from '@/main/features/worktrees/actions/changes'
import { historyScan } from '@/main/features/history/actions/scan'
import { transcriptTailOpen } from '@/main/features/transcript/actions/tail-open'
import { transcriptTailPoll } from '@/main/features/transcript/actions/tail-poll'
import { transcriptTailClose } from '@/main/features/transcript/actions/tail-close'
import { searchQuery } from '@/main/features/search/actions/query'
import { boardSnapshot } from '@/main/features/board/actions/snapshot'
import { boardRefresh } from '@/main/features/board/actions/refresh'
import { claimPreflight } from '@/main/features/claim/actions/preflight'
import { claimApply } from '@/main/features/claim/actions/apply'
import { itemAction } from '@/main/features/item/actions/action'
import { itemDecide } from '@/main/features/item/actions/decide'
import { itemOverride } from '@/main/features/item/actions/override'
import { denialsList } from '@/main/features/denials/actions/list'
import { dispatchControl } from '@/main/features/dispatch/actions/control'
import { runtimePreflightAction } from '@/main/features/runtime/actions/preflight'
import { runtimeProbe } from '@/main/features/runtime/actions/probe'
import { runtimeModelReadingsAction } from '@/main/features/runtime/actions/model-readings'
import { sessionStart } from '@/main/features/session/actions/start'
import { analyzeStartAction } from '@/main/features/analyze/actions/start'
import { analyzeStatusAction } from '@/main/features/analyze/actions/status'
import { flowStart } from '@/main/features/flow/actions/start'
import { flowAvailability } from '@/main/features/flow/actions/availability'
import { sessionCardAnswer } from '@/main/features/session/actions/card-answer'
import { sessionSend } from '@/main/features/session/actions/send'
import { sessionInterrupt } from '@/main/features/session/actions/interrupt'
import { sessionClose } from '@/main/features/session/actions/close'
import { sessionAttach } from '@/main/features/session/actions/attach'
import { sessionList } from '@/main/features/session/actions/list'
import { sessionIndex } from '@/main/features/session/actions/index-list'
import { sessionPermissionAnswer } from '@/main/features/session/actions/permission-answer'
import { sessionInvoke } from '@/main/features/session/actions/invoke'
import { sessionCapacity } from '@/main/features/session/actions/capacity'
import { sessionCapacitySet } from '@/main/features/session/actions/capacity-set'
import { sessionRestoreList } from '@/main/features/session/actions/restore-list'
import { sessionRestore } from '@/main/features/session/actions/restore'
import { sessionRestoreDiscard } from '@/main/features/session/actions/restore-discard'
import { sessionDefaults } from '@/main/features/session/actions/defaults'
import { sessionDefaultsSet } from '@/main/features/session/actions/defaults-set'
import { sessionRename } from '@/main/features/session/actions/rename'
import { sessionEditResend } from '@/main/features/session/actions/edit-resend'
import { sessionControlsSet } from '@/main/features/session/actions/controls-set'
import { sessionQuestionAnswer } from '@/main/features/session/actions/question-answer'
import { sessionPlanAnswer } from '@/main/features/session/actions/plan-answer'
import { sessionPicksAnswer } from '@/main/features/session/actions/picks-answer'
import { sessionFiles } from '@/main/features/session/actions/files'
import { sessionChanges } from '@/main/features/session/actions/changes'
import { sessionMarks } from '@/main/features/session/actions/marks'
import { sessionPinSet } from '@/main/features/session/actions/pin-set'
import { sessionArchiveSet } from '@/main/features/session/actions/archive-set'
import { sessionTaskStop } from '@/main/features/session/actions/task-stop'
import { sessionPlanUsage } from '@/main/features/session/actions/plan-usage'
import { sessionQueueCancel } from '@/main/features/session/actions/queue-cancel'
import { sessionQueueEdit } from '@/main/features/session/actions/queue-edit'
import { ghStackExtension } from '@/main/features/gh/actions/stack-extension'
import { ghStatus } from '@/main/features/gh/actions/status'
import { linearStatusAction } from '@/main/features/linear/actions/status'
import { linearSave } from '@/main/features/linear/actions/save'
import { linearClear } from '@/main/features/linear/actions/clear'
import { linearCheck } from '@/main/features/linear/actions/check'
import { linearSetup } from '@/main/features/linear/actions/setup'
import { linearTeams } from '@/main/features/linear/actions/teams'
import { linearCreateMissing } from '@/main/features/linear/actions/create'
import { linearConnect } from '@/main/features/linear/actions/connect'
import { backlogList } from '@/main/features/backlog/actions/list'
import { backlogDetail } from '@/main/features/backlog/actions/detail'
import { auditList } from '@/main/features/audit/actions/list'
import { incidentsGroups } from '@/main/features/incidents/actions/groups'
import { incidentsList } from '@/main/features/incidents/actions/list'
import { incidentsExport } from '@/main/features/incidents/actions/export'
import { foldersList } from '@/main/features/folders/actions/list'
import { foldersChoose } from '@/main/features/folders/actions/choose'
import { stageResume } from '@/main/features/stage/actions/resume'
import { stageRestart } from '@/main/features/stage/actions/restart'
import { stageDiscard } from '@/main/features/stage/actions/discard'
import { heldApproveStack } from '@/main/features/held/actions/approve-stack'
import { heldForceDispatch } from '@/main/features/held/actions/force-dispatch'
import { stackRetryLink } from '@/main/features/stack/actions/retry-link'
import { notifyNeedsYou } from '@/main/features/notify/actions/needs-you'
import { notifyPrefs } from '@/main/features/notify/actions/prefs'
import { notifyPrefsSet } from '@/main/features/notify/actions/prefs-set'
import { storageReport } from '@/main/features/storage/actions/report'
import { usageSummary } from '@/main/features/usage/actions/summary'
import { releaseStatus } from '@/main/features/release/actions/status'
import { releaseIssues } from '@/main/features/release/actions/issues'
import { releaseRun } from '@/main/features/release/actions/run'
import { updateState } from '@/main/features/update/actions/state'
import { updateCheck } from '@/main/features/update/actions/check'
import { updateDownload } from '@/main/features/update/actions/download'
import { updateDownloadState } from '@/main/features/update/actions/download-state'
import { updateOpen } from '@/main/features/update/actions/open'
import { telemetryState } from '@/main/features/telemetry/actions/state'
import { telemetryConsentSet } from '@/main/features/telemetry/actions/consent-set'
import { telemetryErrorReport } from '@/main/features/telemetry/actions/error-report'
import { telemetryScreenViewed } from '@/main/features/telemetry/actions/screen-viewed'
import { authStatus } from '@/main/features/auth/actions/status'
import { authStart } from '@/main/features/auth/actions/start'
import { authSignOut } from '@/main/features/auth/actions/sign-out'
import { authAppInstall } from '@/main/features/auth/actions/app-install'
import { authTokenService } from '@/main/features/auth/actions/token-service'
import { imageFetchAction } from '@/main/features/image/actions/fetch'

export { events } from '@/main/app/events'
export type { EventMap, EventName } from '@/main/app/events'

export const actions = [
  appInfo,
  reposList,
  reposAdd,
  reposRemove,
  reposOpenConfig,
  reposInspectAdoption,
  reposAdopt,
  reposUpgradePlan,
  reposUpgrade,
  reposProposeChecks,
  reposCreateLabels,
  worktreesReport,
  worktreesCount,
  worktreesReclaim,
  worktreesPurge,
  worktreesDiscardLeftover,
  worktreesChanges,
  historyScan,
  transcriptTailOpen,
  transcriptTailPoll,
  transcriptTailClose,
  searchQuery,
  boardSnapshot,
  boardRefresh,
  claimPreflight,
  claimApply,
  itemAction,
  itemDecide,
  itemOverride,
  dispatchControl,
  runtimePreflightAction,
  runtimeProbe,
  runtimeModelReadingsAction,
  sessionStart,
  flowStart,
  analyzeStartAction,
  analyzeStatusAction,
  flowAvailability,
  sessionSend,
  sessionInterrupt,
  sessionClose,
  sessionAttach,
  sessionList,
  sessionIndex,
  sessionPermissionAnswer,
  sessionInvoke,
  sessionCapacity,
  sessionCapacitySet,
  sessionRestoreList,
  sessionRestore,
  sessionRestoreDiscard,
  sessionDefaults,
  sessionDefaultsSet,
  sessionRename,
  sessionEditResend,
  sessionControlsSet,
  sessionQuestionAnswer,
  sessionPlanAnswer,
  sessionCardAnswer,
  sessionPicksAnswer,
  sessionFiles,
  sessionChanges,
  sessionMarks,
  sessionPinSet,
  sessionArchiveSet,
  sessionTaskStop,
  sessionPlanUsage,
  sessionQueueCancel,
  sessionQueueEdit,
  ghStatus,
  ghStackExtension,
  linearStatusAction,
  linearSave,
  linearClear,
  linearCheck,
  linearSetup,
  linearTeams,
  linearCreateMissing,
  linearConnect,
  backlogList,
  backlogDetail,
  auditList,
  incidentsGroups,
  incidentsList,
  incidentsExport,
  foldersList,
  foldersChoose,
  stageResume,
  stageRestart,
  stageDiscard,
  heldForceDispatch,
  heldApproveStack,
  stackRetryLink,
  notifyNeedsYou,
  notifyPrefs,
  notifyPrefsSet,
  storageReport,
  usageSummary,
  denialsList,
  releaseStatus,
  releaseIssues,
  releaseRun,
  updateState,
  updateCheck,
  updateDownload,
  updateDownloadState,
  updateOpen,
  telemetryState,
  telemetryConsentSet,
  telemetryErrorReport,
  telemetryScreenViewed,
  authStatus,
  authStart,
  authSignOut,
  authAppInstall,
  authTokenService,
  imageFetchAction,
] as const

export type AnyAction = (typeof actions)[number]

/** Name → kind, request and response, all derived from the definitions above. */
export type ActionMap = {
  [A in AnyAction as A['name']]: { readonly kind: A['kind']; readonly input: z.input<A['input']>; readonly output: Awaited<ReturnType<A['run']>> }
}

export type ActionName = keyof ActionMap
export type QueryName = { [N in ActionName]: ActionMap[N]['kind'] extends 'query' ? N : never }[ActionName]
export type MutationName = Exclude<ActionName, QueryName>
