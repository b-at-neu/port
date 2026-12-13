// DESIGN §4 ControlsBox — model, mode and effort selects, the context and usage meters, cost and time; pinned under the pane's tabs.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ContextMeter } from '@/renderer/components/context-meter'
import { UsageMeter } from '@/renderer/components/usage-meter'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { formatDuration } from '@/renderer/lib/time'
import type { SessionControls, SessionEffort } from '@/utils/hosting/controls'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { formatCost } from '@/utils/hosting/usage'
import { DEFAULT_SELECT_VALUE, MODE_OPTIONS, controlsBoxState, effortLabel, sessionElapsedMs, usageMeterOf } from '@/renderer/session/controls-model'
import {
  controlsChangeFailed,
  COST_CAPTION,
  EFFORT_CAPTION,
  MODE_CAPTION,
  MODEL_CAPTION,
  MODELS_LOADING,
  NO_READING,
  SAVING,
  TIME_CAPTION,
} from '@/renderer/session/controls-copy'
import { controlsDisabledReason } from '@/renderer/session/model'

type ControlField = 'permissionMode' | 'model' | 'effort'

interface Patch {
  readonly permissionMode?: SessionControls['permissionMode']
  readonly model?: string
  readonly effort?: SessionEffort | null
}

const PLAN_USAGE_POLL_MS = 60_000

const TRIGGER_CLASS = 'h-7 w-full min-w-0 text-small [&>span]:truncate'

export function ControlsBox({ snapshot }: { readonly snapshot: HostedSessionSnapshot }) {
  const [pending, setPending] = useState<ControlField | null>(null)
  const setControls = useActionMutation('session.controlsSet')
  const sessions = useIpcQuery('session.list')
  const planUsage = useIpcQuery('session.planUsage', undefined, { refetchInterval: PLAN_USAGE_POLL_MS })
  const now = useNow()
  const { controls, models, usage } = snapshot
  const state = controlsBoxState(controls, models)
  const reason = controlsDisabledReason(snapshot.phase, snapshot.stage)
  const usageMeter = usageMeterOf(sessions.data ?? [snapshot], planUsage.data ?? null, now)
  const elapsed = sessionElapsedMs(snapshot, now)

  async function apply(patch: Patch, field: ControlField): Promise<void> {
    setPending(field)
    const result = await setControls.perform({ sessionKey: snapshot.sessionKey, ...patch })
    setPending(null)
    if (result !== 'unreachable' && !result.ok) toast.error(controlsChangeFailed(result.kind === 'rejected' ? result.message : result.kind))
  }

  const locked = reason !== null || pending !== null
  const modelReason = reason ?? state.modelsUnavailable
  const modelDisabled = locked || state.modelsPending || state.modelsUnavailable !== null || state.modelOptions.length === 0
  const effortReason = reason ?? state.effortDisabledReason

  return (
    <div data-slot="controls-box" className="sticky bottom-0 flex shrink-0 flex-col gap-3 rounded-lg border border-border bg-card p-3">
      <div className="grid grid-cols-3 gap-2">
        <Field caption={MODEL_CAPTION} slot="controls-model" reason={modelReason}>
          <Select
            value={controls.model ?? DEFAULT_SELECT_VALUE}
            disabled={modelDisabled}
            onValueChange={(value) => {
              if (value !== DEFAULT_SELECT_VALUE) void apply({ model: value }, 'model')
            }}
          >
            <SelectTrigger className={TRIGGER_CLASS}>
              <SelectValue>{pending === 'model' ? SAVING : state.modelsPending ? MODELS_LOADING : state.modelLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {state.modelOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field caption={MODE_CAPTION} slot="controls-mode" reason={reason}>
          <Select value={state.mode.value} disabled={locked} onValueChange={(value) => void apply({ permissionMode: value as SessionControls['permissionMode'] }, 'permissionMode')}>
            <SelectTrigger className={TRIGGER_CLASS}>
              <SelectValue>{pending === 'permissionMode' ? SAVING : state.mode.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {MODE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field caption={EFFORT_CAPTION} slot="controls-effort" reason={effortReason}>
          <Select
            value={controls.effort ?? DEFAULT_SELECT_VALUE}
            disabled={locked || effortReason !== null}
            onValueChange={(value) => void apply({ effort: value === DEFAULT_SELECT_VALUE ? null : (value as SessionEffort) }, 'effort')}
          >
            <SelectTrigger className={TRIGGER_CLASS}>
              <SelectValue>{pending === 'effort' ? SAVING : effortLabel(controls.effort)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_SELECT_VALUE}>Default</SelectItem>
              {state.effortOptions.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effortLabel(effort)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <ContextMeter usage={usage} />
      {usageMeter !== null ? <UsageMeter meter={usageMeter} now={now} /> : null}

      <div className="grid grid-cols-2 gap-2">
        <Reading caption={COST_CAPTION} value={formatCost(usage?.costUsd ?? null)} />
        <Reading caption={TIME_CAPTION} value={elapsed === null ? NO_READING : formatDuration(elapsed)} />
      </div>
    </div>
  )
}

function Field({ caption, slot, reason, children }: { readonly caption: string; readonly slot: string; readonly reason: string | null; readonly children: ReactNode }) {
  const body = (
    <span data-slot={slot} className="flex min-w-0 flex-col gap-1">
      <span className="text-meta text-muted-foreground">{caption}</span>
      {children}
    </span>
  )
  if (reason === null) return body
  return (
    <Tooltip>
      <TooltipTrigger asChild>{body}</TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  )
}

function Reading({ caption, value }: { readonly caption: string; readonly value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-meta text-muted-foreground">{caption}</span>
      <span className="text-small tabular-nums">{value}</span>
    </div>
  )
}
