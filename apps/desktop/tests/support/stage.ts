import type { StageLauncher, StageLaunchRequest } from '@/types/dispatch'
import type { HostedSessionSnapshot, HostedStore, SessionKey } from '@/types/hosting'
import type { RunStore, StageLauncherHandle } from '@/types/stage'
import type { StageOutcome } from '@/types/stage-session'
import type { StagePlanFile } from '@/utils/pipeline/ticket'
import type { RepoId } from '@/utils/repos'
import { sessionSnapshot } from './session-snapshot'

/** A hosted store and a launcher whose sessions the test ends, joins or hands back. A launch records its run exactly as the real launcher does. */
export function scriptedStage(runs: RunStore, repoId: RepoId, now: () => Date) {
  const sessions = new Map<SessionKey, HostedSessionSnapshot>()
  const launches: StageLaunchRequest[] = []

  const closed: SessionKey[] = []

  // Only what the dispatcher reads: the sessions, the room for another, and closing one, which ends it as the real store does.
  const store = {
    snapshotOf: (key: SessionKey) => sessions.get(key) ?? null,
    list: () => [...sessions.values()],
    capacity: () => Promise.resolve({ limit: 4, ceiling: 8 }),
    close: (key: SessionKey) => {
      closed.push(key)
      const held = sessions.get(key)
      if (held !== undefined) sessions.set(key, { ...held, phase: 'ended' })
      return Promise.resolve({ ok: true as const })
    },
  } as unknown as HostedStore

  let held: Promise<void> | null = null

  const launcher: StageLauncher & Pick<StageLauncherHandle, 'supersede'> = {
    launch: async (request) => {
      launches.push(request)
      const sessionKey = `hosted-${String(launches.length)}` as SessionKey
      const worktree = `/wt/${String(launches.length)}`
      sessions.set(sessionKey, sessionSnapshot({ sessionKey, repoId, phase: 'streaming', workspace: { folder: worktree, root: '/repo', worktree: { path: worktree, branch: null }, base: null } }))
      const gate = held
      held = null
      if (gate !== null) await gate
      await runs.start(repoId, {
        id: `run-${String(launches.length)}`,
        stage: request.stage,
        item: { kind: request.kind, number: request.number },
        agent: request.agent,
        model: request.model,
        title: request.title,
        sessionKey,
        claudeSessionId: 'sdk-1',
        worktree: { path: worktree, branch: null, baseSha: 'abc' },
        startedAt: now().toISOString(),
        endedAt: null,
        outcome: null,
        handback: null,
        costUsd: null,
        operatorJoinedAt: null,
        failure: null,
        interruption: null,
        networkRetries: 0,
        asking: null,
        plan: null,
        leftover: null,
      })
      return { ok: true, sessionKey }
    },
    supersede: (repo, runId) => runs.interrupt(repo, runId, { reason: 'superseded-by-merge', detail: null, resetsAt: null, costUsd: null, outcome: null }),
  }

  return {
    store,
    launcher,
    launches,
    /** The keys closed through the hosted store, in order. */
    closed,
    /** The next launch waits, after its session exists, before recording its run; the returned function lets it go on. */
    holdNextLaunch: (): (() => void) => {
      let release: () => void = () => undefined
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      return release
    },
    /** The session ends: its worktree stays, and nothing was handed back. */
    end: (key: SessionKey) => {
      const held = sessions.get(key)
      if (held !== undefined) sessions.set(key, { ...held, phase: 'ended' })
    },
    /** A completed hand-back as the launcher records it: the run ends with its outcome. */
    handBack: async (key: SessionKey, outcome: StageOutcome, plan?: StagePlanFile) => {
      const held = sessions.get(key)
      if (held !== undefined) sessions.set(key, { ...held, phase: 'ended' })
      const runId = `run-${key.slice('hosted-'.length)}`
      if (plan !== undefined) await runs.plan(repoId, runId, plan)
      await runs.ended(repoId, runId, outcome)
    },
  }
}
