// The one in-process MCP server every stage session gets: `check_artifact`, `ask_human`, `explain_protected_edit`, `handback` and `report_blocked`, plus `push` for implement and revise, built per session so each handler is bound to its own session, mode and run.
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import { STAGE_MCP_SERVER, artifactToolDefinition } from '@/main/sessions/hosting/artifact-tool'
import { askHumanToolDefinition, type AskHuman } from '@/main/sessions/hosting/ask-human-tool'
import { explainToolDefinition } from '@/main/sessions/hosting/explain-tool'
import { handbackToolDefinitions, type RecordHandback } from '@/main/sessions/hosting/handback-tools'
import { presentPlanToolDefinition } from '@/main/sessions/hosting/present-plan-tool'
import { pushToolDefinition, type PushBranch } from '@/main/sessions/hosting/push-tool'
import { worktreeRelPath } from '@/main/sessions/hosting/stage-policy'
import type { CommandRunner, PathOps } from '@/types/platform'
import type { StageMode } from '@/types/stage-labels'

export interface PortServerParams {
  readonly artifact: { readonly run: CommandRunner; readonly cwd: string; readonly script: string; readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom' | 'toPosix'> }
  readonly mode: StageMode
  readonly record: RecordHandback
  readonly ask: AskHuman
  readonly explain: (path: string, reason: string) => void
  readonly push: PushBranch
  /** A plan session on the light plan model may hand the ticket to the stronger one. */
  readonly offerStrongerModel?: boolean
}

// A refresh is the revise agent pushing a rebased branch.
const PUSHING_MODES: ReadonlySet<StageMode> = new Set(['impl', 'revise', 'refresh'])

export function createPortServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, params: PortServerParams): McpSdkServerConfigWithInstance {
  const tools = [
    artifactToolDefinition(sdk, params.artifact),
    askHumanToolDefinition(sdk, params.ask),
    explainToolDefinition(sdk, { relPathOf: (rawPath) => worktreeRelPath(params.artifact.cwd, rawPath, params.artifact.pathOps), record: params.explain }),
    ...handbackToolDefinitions(sdk, params.mode, params.record, params.offerStrongerModel),
    ...(params.mode === 'plan' ? [presentPlanToolDefinition(sdk)] : []),
    ...(PUSHING_MODES.has(params.mode) ? [pushToolDefinition(sdk, params.push)] : []),
  ]
  return sdk.createSdkMcpServer({ name: STAGE_MCP_SERVER, tools })
}
