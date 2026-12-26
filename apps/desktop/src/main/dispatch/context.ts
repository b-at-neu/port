// The narrow ctx picks the dispatch modules take; a full AppContext satisfies each one structurally.
import type { GitHubReadContext } from '@/main/github/context'
import type { PipelineMemos, StateWriteContext } from '@/main/pipeline/context'
import type { Platform } from '@/main/platform'
import type { Repos } from '@/main/repos'
import type { DenialLedgerStore } from '@/types/denial-ledger'
import type { Dispatcher, RunStateStore } from '@/types/dispatch'
import type { HostedStore } from '@/types/hosting'
import type { LinearSetupGate } from '@/types/linear'
import type { RunStore, StageLauncherHandle } from '@/types/stage'
import type { PipelineWatcher } from '@/types/state'
import type { Telemetry } from '@/types/telemetry'
import type { RepoId } from '@/utils/repos'

export interface DispatchLive {
  readonly hostedStore: Pick<HostedStore, 'snapshotOf' | 'list' | 'capacity' | 'close' | 'start' | 'send' | 'dismiss'>
  readonly stageLauncher: StageLauncherHandle
  readonly dispatcher: Dispatcher
  readonly watcher: Pick<PipelineWatcher, 'republish' | 'refresh' | 'snapshot'>
  readonly memos: PipelineMemos
}

export type DispatchContext = StateWriteContext &
  GitHubReadContext &
  Pick<Platform, 'paths' | 'git' | 'clock' | 'fs'> & {
    readonly repos: Pick<Repos, 'list'>
    readonly linearSetup: Pick<LinearSetupGate, 'verdict'>
    readonly telemetry: Pick<Telemetry, 'track'>
    readonly stores: { readonly runs: RunStore; readonly runStates: RunStateStore }
    readonly live: Pick<DispatchLive, 'hostedStore' | 'stageLauncher' | 'watcher' | 'memos'>
  }

export type AutoPlanContext = StateWriteContext &
  Pick<Platform, 'git' | 'clock' | 'paths'> & {
    readonly repos: Pick<Repos, 'list'>
    readonly stores: { readonly runStates: RunStateStore }
    readonly live: { readonly watcher: Pick<PipelineWatcher, 'republish' | 'refresh'>; readonly stageLauncher: Pick<StageLauncherHandle, 'planCardOf' | 'answerPlan' | 'holdsPlanSession'> }
  }

export type HaltContext = StateWriteContext &
  Pick<Platform, 'clock' | 'paths'> & {
    readonly stores: { readonly runStates: RunStateStore }
    readonly live: { readonly dispatcher: Pick<Dispatcher, 'stopFor' | 'status' | 'standDown'> }
  }

export type StageLaunchContext = Pick<Platform, 'git' | 'fs' | 'clock' | 'paths'> & {
  readonly telemetry: Pick<Telemetry, 'track'>
  readonly stores: { readonly runs: RunStore; readonly denialLedger: Pick<DenialLedgerStore, 'record'>; readonly pipelineState: Pick<StateWriteContext['stores']['pipelineState'], 'ticket'> }
  readonly live: {
    readonly watcher: Pick<PipelineWatcher, 'refresh'>
    readonly hostedStore: Pick<HostedStore, 'list' | 'close' | 'start' | 'send' | 'dismiss' | 'snapshotOf' | 'answerCard' | 'pendingCardOf'>
    readonly dispatcher: Pick<Dispatcher, 'recordOutcome' | 'recordResumedTurn' | 'presentPlan' | 'reopenPlan' | 'approvePlan' | 'replanPlan'>
  }
}

export type RecoverContext = StateWriteContext &
  Pick<Platform, 'paths'> & {
    readonly repos: Pick<Repos, 'list'>
    readonly stores: { readonly runs: RunStore }
    readonly live: {
      readonly hostedStore: Pick<HostedStore, 'list' | 'capacity'>
      readonly stageLauncher: Pick<StageLauncherHandle, 'resume' | 'launch'>
      readonly watcher: Pick<PipelineWatcher, 'snapshot'>
    }
  }

export type SweepContext = RecoverContext & {
  readonly live: { readonly watcher: Pick<PipelineWatcher, 'republish'> }
}

/** A failed read is retried by the scheduled poll, so it is never surfaced here. */
export function requestRead(ctx: { readonly live: { readonly watcher: Pick<PipelineWatcher, 'refresh'> } }, repoId: RepoId): void {
  void ctx.live.watcher.refresh({ repoId, source: 'github' }).catch(() => undefined)
}
