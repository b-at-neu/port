// The one in-process MCP server every stage session gets: `check_artifact`, `ask_human`, `handback` and `report_blocked`, built per session so each handler is bound to its own session, mode and run.
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import { STAGE_MCP_SERVER, artifactToolDefinition } from '@/main/sessions/hosting/artifact-tool'
import { askHumanToolDefinition, type AskHuman } from '@/main/sessions/hosting/ask-human-tool'
import { handbackToolDefinitions, type RecordHandback } from '@/main/sessions/hosting/handback-tools'
import type { CommandRunner, PathOps } from '@/types/platform'
import type { StageMode } from '@/types/stage-labels'

export interface PortServerParams {
  readonly artifact: { readonly run: CommandRunner; readonly cwd: string; readonly script: string; readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom'> }
  readonly mode: StageMode
  readonly record: RecordHandback
  readonly ask: AskHuman
}

export function createPortServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, params: PortServerParams): McpSdkServerConfigWithInstance {
  const tools = [artifactToolDefinition(sdk, params.artifact), askHumanToolDefinition(sdk, params.ask), ...handbackToolDefinitions(sdk, params.mode, params.record)]
  return sdk.createSdkMcpServer({ name: STAGE_MCP_SERVER, tools })
}
