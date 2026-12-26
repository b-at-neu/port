// One handler per action, so the exhaustive `FixtureHandlers` type fails `pnpm typecheck` when a new action ships with none. No handler throws or causes a side effect.
import type { ActionInput, ActionName, ActionOutput } from '@/types/ipc'
import type { RepoRunState } from '@/types/dispatch'
import { RUN_TARGET } from '@/types/dispatch'
import type { TranscriptSource } from '@/utils/sessions/transcript'
import { DEFAULT_SESSION_DEFAULTS } from '@/types/hosting'
import { DEFAULT_NOTIFICATION_PREFS } from '@/types/settings'
import { fixtureDenialLedger, fixtureStorageReport, fixtureUsageSummary } from './settings'
import { fixtureBoardSnapshot } from './board'
import { fixtureAnalyzeStatusFor } from './analyze'
import { fixtureAuditRead } from './audit'
import { FIXTURE_LINEAR_CONNECT, FIXTURE_LINEAR_TEAMS, fixtureLinearCreate, fixtureLinearSetupFor } from './linear'
import { fixtureIncidentExport, fixtureIncidentGroups, fixtureIncidentList } from './incidents'
import { fixtureBacklog } from './backlog'
import { fixtureBacklogDetail } from './backlog-detail'
import { fixtureReleaseIssues, fixtureReleaseStatus } from './releases'
import { fixtureClaimPreflight } from './dialogs'
import { fixtureFolders, fixtureSessionChanges } from './folders'
import { fixtureInspectionFor } from './adoption'
import { fixtureRepositoriesFor } from './repos'
import { fixtureUpgradePlanFor } from './upgrade'
import { fixtureAttachEntries } from './entries'
import { fixturePermissionSnapshots, fixtureSessionAttach, fixtureSessionSnapshots, STREAMING_KEY } from './sessions'
import { fixtureSearchResult, fixtureSessionsScan } from './session-history'
import { fixtureSessionIndex } from './session-index'
import type { FixtureScenario } from '@/types/fixtures'
import type { BoardSnapshot } from '@/types/board'
import { FIXTURE_REGISTRY_ERROR, fixtureAppFailureBoard, fixtureFailingBacklog, fixtureFailingBoard, fixtureFailingSessionScan } from './failing'
import { fixtureUpdateDownload, fixtureUpdateState } from './update'
import { fixtureEmptySessionScan, fixtureUnregisteredBoard } from './unregistered'
import { fixtureWorktreesPurge, fixtureWorktreesReclaim, fixtureWorktreesReport } from './worktrees'

/** Exhaustive by construction: a new action fails `pnpm typecheck` in
 *  `fixtureHandlers`'s own return literal until a fixture exists for it. */
type FixtureHandlers = { readonly [N in ActionName]: (request: ActionInput<N>) => ActionOutput<N> }

// Pins the live sidebar session and a History row; archives a second History row, per the Implementation checklist.
const FIXTURE_MARKS = { pinned: ['fixture-claude-1', 'fixture-history-2'], archived: ['fixture-history-3'] }

function boardFor(now: Date, scenario: FixtureScenario): BoardSnapshot {
  if (scenario === 'unregistered') return fixtureUnregisteredBoard(now)
  if (scenario === 'failing') return fixtureFailingBoard(now)
  if (scenario === 'app-not-installed') return fixtureAppFailureBoard(now, 'app-not-installed')
  if (scenario === 'service-down') return fixtureAppFailureBoard(now, 'service-unreachable')
  if (scenario === 'signed-out') return fixtureAppFailureBoard(now, 'unauthenticated')
  if (scenario === 'no-access') return fixtureAppFailureBoard(now, 'forbidden')
  return fixtureBoardSnapshot(now, scenario)
}

function transcriptSourceFor(sessionId: string, agentId: string | null, now: Date): TranscriptSource {
  return { sessionId, agentId, path: '', sizeBytes: 0, modifiedAt: now.toISOString(), recordCount: 0, malformedLines: 0 }
}

export function fixtureHandlers(now: Date, scenario: FixtureScenario = 'populated'): FixtureHandlers {
  return {
    // --- Screen reads, populated -------------------------------------------
    'app.info': () => ({ app: '0.1.0', electron: '38.2.1', node: '22.14.0', chromium: '140.0.0.0', commit: null, releaseBuild: true }),

    'repos.list': () => {
      if (scenario === 'unregistered' || scenario === 'nothing-set-up') return { ok: true, repositories: [] }
      if (scenario === 'registry-error') return FIXTURE_REGISTRY_ERROR
      return { ok: true, repositories: fixtureRepositoriesFor(scenario) }
    },

    'board.snapshot': () => boardFor(now, scenario),
    'board.refresh': () => boardFor(now, scenario),

    'runtime.preflight': () => ({
      checkedAt: now.toISOString(),
      executable: scenario === 'nothing-set-up' ? null : { path: '/usr/local/bin/claude' },
      version: scenario === 'nothing-set-up' ? null : { raw: '2.1.3', belowMinimum: false },
      credentials: { present: scenario !== 'nothing-set-up', expiresAt: null, hasRefreshToken: scenario !== 'nothing-set-up' },
      apiKeyInEnvironment: false,
      diagnosis: scenario === 'nothing-set-up' ? 'cli-missing' : 'unverified',
      detail: null,
    }),
    'runtime.modelReadings': () =>
      scenario === 'older-model' ? { sonnet: { requested: 'sonnet', reported: 'claude-sonnet-4-6', cliVersion: '2.1.3', startedAt: now.toISOString() } } : {},
    'worktrees.count': () => ({ count: 3, unreadable: [] }),

    'history.scan': () => {
      if (scenario === 'unregistered') return fixtureEmptySessionScan(now)
      if (scenario === 'failing') return fixtureFailingSessionScan(now)
      return fixtureSessionsScan(now)
    },

    'session.list': () => {
      if (scenario === 'unregistered') return []
      if (scenario === 'empty') return []
      const sessions = fixtureSessionSnapshots(now, scenario)
      return scenario === 'attention' ? [...sessions, ...fixturePermissionSnapshots(now)] : sessions
    },
    'session.index': () => (scenario === 'empty' || scenario === 'unregistered' ? [] : fixtureSessionIndex(now)),
    'session.planUsage': () => {
      if (scenario === 'empty' || scenario === 'unregistered') return null
      if (scenario === 'failing') return { fiveHour: { percent: 93, resetsAt: new Date(now.getTime() + 2 * 3_600_000).toISOString() }, meter: { warning: 75, critical: 90 } }
      if (scenario === 'first-run') return { fiveHour: { percent: 0, resetsAt: null }, meter: { warning: 75, critical: 90 } }
      return { fiveHour: { percent: 82, resetsAt: new Date(now.getTime() + 2 * 3_600_000).toISOString() }, meter: { warning: 75, critical: 90 } }
    },
    'session.capacity': () => ({ limit: 4, ceiling: 8 }),
    'session.capacitySet': () => ({ limit: 4, ceiling: 8 }),
    'session.restoreList': () => ({ entries: [] }),

    // --- Click-only reads, valid and populated ------------------------------
    'worktrees.report': (request) => fixtureWorktreesReport(now, request.id),
    'worktrees.reclaim': (request) => fixtureWorktreesReclaim(now, request.force),
    'worktrees.purge': () => fixtureWorktreesPurge(now),
    'worktrees.discardLeftover': () => ({ ok: true }),
    'worktrees.changes': () => ({ ok: true, paths: ['apps/desktop/src/renderer/lib/setup-copy.ts'] }),

    'transcript.tailOpen': (request) => ({ ok: true, tailId: 'fixture-tail', source: transcriptSourceFor(request.sessionId, request.agentId, now), entries: fixtureAttachEntries(now) }),
    'transcript.tailPoll': () => ({ ok: true, source: transcriptSourceFor('fixture-session', null, now), appended: [], patched: [], hasMore: false }),
    'transcript.tailClose': () => undefined,

    'search.query': () => fixtureSearchResult(now),

    'claim.preflight': () => fixtureClaimPreflight(now),

    'runtime.probe': (request) => ({ checkedAt: now.toISOString(), repo: request.repoId === null ? null : 'acme/widgets', elapsedMs: 420, apiKeyInEnvironment: false, diagnosis: 'verified', detail: null }),

    // --- Writes, never a side effect ---------------------------------------
    'repos.add': () => ({ ok: true, outcome: 'cancelled' }),
    'repos.remove': () => ({ ok: true, repositories: fixtureRepositoriesFor(scenario) }),
    'repos.openConfig': () => ({ ok: true, path: '.claude/port.config.json' }),
    'repos.adopt': () => ({ kind: 'refused', reason: 'Not available in fixture mode.' }),
    'repos.proposeChecks': () => ({ ok: true, kind: 'proposed', number: 1, url: 'https://github.com/acme/widgets/pull/1' }),
    'repos.upgradePlan': (request) => fixtureUpgradePlanFor(request.repoId),
    'repos.upgrade': () => ({ kind: 'refused', reason: 'Not available in fixture mode.' }),
    'repos.createLabels': () => ({ ok: false, kind: 'refused', message: 'Not available in fixture mode.', created: [] }),
    'repos.inspectAdoption': (request) => fixtureInspectionFor(request.repoId),

    'item.action': () => ({ ok: true, outcome: { kind: 'no-op' }, ended: false }),

    'item.override': () => ({ ok: true, outcome: { kind: 'no-op' }, ended: false, startsNow: false }),

    'item.decide': () => ({ ok: true, comment: null, labels: { kind: 'no-op' } }),

    'dispatch.control': (request) => {
      const runState: RepoRunState = { repoId: request.repoId, state: RUN_TARGET[request.command], since: now.toISOString() }
      if (request.command === 'run') return { ok: true, command: 'run', repoId: request.repoId, runState }
      if (request.command === 'drain') return { ok: true, command: 'drain', repoId: request.repoId, runState, persisted: false }
      return { ok: true, command: 'pause', repoId: request.repoId, runState, report: { kind: 'completed', items: [] }, released: true }
    },

    'claim.apply': () => ({ kind: 'refused', verdict: { kind: 'not-found' } }),

    'session.start': () => ({ ok: false, kind: 'runtime', diagnosis: 'unverified', detail: 'Fixture mode: sessions are not started.' }),
    'flow.start': () => ({ ok: false, kind: 'start-failed', reason: 'Fixture mode: sessions are not started.' }),
    'analyze.start': () => ({ ok: false, kind: 'start-failed', reason: 'Fixture mode: sessions are not started.' }),
    'analyze.status': (request) => fixtureAnalyzeStatusFor(request.repoId, now),
    'session.editResend': () => ({ ok: false, kind: 'runtime', diagnosis: 'unverified', detail: 'Fixture mode: sessions are not started.' }),
    'session.send': () => ({ ok: false, kind: 'unknown-session' }),
    'session.interrupt': () => ({ ok: false, kind: 'unknown-session' }),
    'session.close': () => ({ ok: false, kind: 'unknown-session' }),
    'session.attach': (request) => fixtureSessionAttach(request.sessionKey, now, scenario),
    'session.permissionAnswer': () => ({ ok: false, kind: 'unknown-session' }),
    'session.invoke': () => ({ ok: false, kind: 'unknown-session' }),
    'session.restore': () => ({ ok: false, kind: 'unknown-restore' }),
    'session.restoreDiscard': () => ({ ok: true }),

    'gh.status': () => ({ kind: 'present', checkedAt: now.toISOString(), version: '2.40.1' }),
    'gh.stackExtension': () => ({ kind: scenario === 'nothing-set-up' ? 'missing' : 'installed', checkedAt: now.toISOString() }),
    'linear.status': () => (scenario === 'failing' ? { source: null, refusal: { kind: 'missing', message: 'No Linear API key. Add one in port, or set LINEAR_API_KEY.' } } : { source: 'stored', refusal: null }),
    'linear.save': () => ({ ok: true, viewer: { name: 'Octo Operator', organization: 'Octo' } }),
    'linear.clear': () => ({ ok: true }),
    'linear.setup': (request) => ({ ok: true, result: fixtureLinearSetupFor(request.teamKey ?? 'ENG') }),
    'linear.teams': () => FIXTURE_LINEAR_TEAMS,
    'linear.createMissing': (request) => fixtureLinearCreate(request.teamKey),
    'linear.connect': () => FIXTURE_LINEAR_CONNECT,
    'linear.check': (request) => ({ ok: true, viewer: { name: 'Octo Operator', organization: 'Octo' }, team: { id: 'team-1', key: request.teamKey, name: 'Engineering' } }),
    'backlog.list': (request) => (scenario === 'failing' ? fixtureFailingBacklog(now, request.repoId) : fixtureBacklog(now, request.repoId)),
    'backlog.detail': (request) => fixtureBacklogDetail(now, scenario, request),
    'audit.list': (request) => fixtureAuditRead(now, scenario, request),
    'incidents.groups': () => fixtureIncidentGroups(now, scenario),
    'incidents.list': (request) => fixtureIncidentList(now, scenario, request),
    'incidents.export': () => fixtureIncidentExport(),
    'session.defaults': () => DEFAULT_SESSION_DEFAULTS,
    'session.defaultsSet': (request) => request,
    'session.rename': () => ({ ok: false, kind: 'unknown-session' }),
    'session.controlsSet': () => ({ ok: false, kind: 'unknown-session' }),
    'session.questionAnswer': () => ({ ok: false, kind: 'unknown-session' }),
    'session.planAnswer': () => ({ ok: false, kind: 'unknown-session' }),
    'session.cardAnswer': () => ({ ok: false, kind: 'unknown-session' }),
    'session.picksAnswer': () => ({ ok: false, kind: 'unknown-session' }),
    'flow.availability': () => ({ kind: 'ready' }),
    'session.files': () => ({ ok: false, kind: 'unknown-session' }),

    'folders.list': () => ({ folders: fixtureFolders(now) }),
    'folders.choose': () => ({ outcome: 'cancelled' }),
    'session.changes': (request) => (request.sessionKey === STREAMING_KEY ? fixtureSessionChanges(now) : { ok: false, kind: 'unknown-session', message: `no session is open for key '${request.sessionKey}'` }),
    'session.marks': () => FIXTURE_MARKS,
    'session.pinSet': (request) => ({ ok: true, marks: { ...FIXTURE_MARKS, pinned: request.pinned ? [...FIXTURE_MARKS.pinned, request.sessionId] : FIXTURE_MARKS.pinned.filter((id) => id !== request.sessionId) } }),
    'session.archiveSet': (request) => ({ ok: true, marks: { ...FIXTURE_MARKS, archived: request.archived ? [...FIXTURE_MARKS.archived, request.sessionId] : FIXTURE_MARKS.archived.filter((id) => id !== request.sessionId) } }),
    'session.taskStop': () => ({ ok: true }),
    'session.queueCancel': () => ({ ok: true }),
    'session.queueEdit': () => ({ ok: true }),

    'stage.resume': () => ({ kind: 'unknown-stage' }),
    'stage.restart': () => ({ kind: 'unknown-stage' }),
    'stage.discard': () => ({ kind: 'unknown-stage' }),
    'held.forceDispatch': () => ({ kind: 'ok' }),
    'held.approveStack': () => ({ kind: 'ok' }),
    'stack.retryLink': () => ({ kind: 'ok' }),
    'notify.needsYou': () => undefined,
    'notify.prefs': () => DEFAULT_NOTIFICATION_PREFS,
    'notify.prefsSet': (request) => request,
    'telemetry.state': () => ({
      sends: true,
      enabled: true,
      readable: true,
      noticeDue: scenario === 'first-run',
      installId: '6f1c1d52-6a52-4b6e-9a43-0d3a3b1d2c11',
      privacyUrl: 'https://github.com/port-ai-app/port/blob/main/docs/PRIVACY.md',
      termsUrl: 'https://github.com/port-ai-app/port/blob/main/docs/TERMS.md',
    }),
    'telemetry.consentSet': () => ({ ok: true }),
    'telemetry.errorReport': () => undefined,
    'telemetry.screenViewed': () => undefined,
    'storage.report': () => fixtureStorageReport(),
    'usage.summary': () => fixtureUsageSummary(now),
    'denials.list': () => fixtureDenialLedger(now, scenario),
    'release.status': (request) => fixtureReleaseStatus(now, scenario, request.repoId),
    'release.issues': (request) => fixtureReleaseIssues(scenario, request),
    'update.state': () => fixtureUpdateState(now, scenario, 'startup'),
    'update.check': () => fixtureUpdateState(now, scenario, 'manual'),
    'update.download': () => fixtureUpdateDownload(now, scenario),
    'update.downloadState': () => fixtureUpdateDownload(now, scenario),
    'update.open': () => fixtureUpdateDownload(now, scenario),
    'release.run': () => ({ kind: 'refused', reason: 'unsupported', message: 'Fixture mode: releases are not cut.' }),

    'auth.status': () => (scenario === 'nothing-set-up' || scenario === 'signed-out' ? { kind: 'signed-out' } : { kind: 'signed-in', login: 'octo-operator' }),
    'auth.start': () => ({ error: 'Not available in fixture mode.' }),
    'auth.signOut': () => undefined,
    'auth.appInstall': () => {
      if (scenario === 'app-not-installed') return { kind: 'not-installed', installUrl: 'https://github.com/apps/port-agent/installations/new' }
      if (scenario === 'signed-out' || scenario === 'no-access') return { kind: scenario }
      return { kind: 'installed' }
    },
    'auth.tokenService': () => ({ reachable: scenario !== 'service-down', checkedAt: now.toISOString() }),
    'image.fetch': () => ({ ok: false, kind: 'blocked' }),
  }
}
