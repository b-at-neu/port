// Pure mapping from SessionStartMode to Options. sessionId is deliberately never passed; init stays the single source.
import type { CanUseTool, HookCallback, McpSdkServerConfigWithInstance, Options } from '@/main/platform/sdk'
import { STAGE_MCP_SERVER } from '@/main/sessions/hosting/artifact-tool'
import { ISSUE_BODY_GUARD_MESSAGE, LABEL_GUARD_MESSAGE, issueBodyWriteOf, labelWriteOf } from '@/main/sessions/hosting/label-guard'
import { ESCALATION_BODY_GUARD_MESSAGE, escalationBodyProblem, prCommentBodyFileOf } from '@/main/sessions/hosting/escalation-guard'
import { PUSH_GUARD_MESSAGE, gitPushOf } from '@/main/sessions/hosting/push-guard'
import { readTextFile } from '@/main/platform/files'
import { pathOps } from '@/main/platform/paths'
import type { SessionDefaults, SessionStartMode } from '@/types/hosting'
import { FLOW_MCP_SERVER, flowToolName, type FlowDecide } from '@/main/sessions/hosting/flow-policy'
import type { StageAgentDefinition, StageAgentLaunch } from '@/types/stage'

/** Explicit, never omitted — `[]` would drop the repository's deny rules, plugins, and `CLAUDE.md`. */
export const SETTING_SOURCES: readonly ('user' | 'project' | 'local')[] = ['user', 'project', 'local']

/** Stage sessions run a 1M window, so without this they would only compact near it. */
export const STAGE_AUTO_COMPACT_WINDOW = 200_000

interface BuildSessionOptionsParams {
  readonly mode: SessionStartMode
  readonly cwd: string
  /** Never left to the SDK's own bundled fallback. */
  readonly executablePath: string
  readonly canUseTool: CanUseTool
  /** `model` is set only when non-null, matching Claude Code's own default. Ignored entirely when `stage` is set. */
  readonly defaults: SessionDefaults
  /** Non-null only for a stage session: the inline agent, its model, and the bundle root it may read; `permissionMode` is always `'default'` — `defaults` is never read. */
  readonly stage: { readonly agent: StageAgentLaunch; readonly instructionsRoot: string; readonly portServer: McpSdkServerConfigWithInstance; readonly model: string; readonly disabledPlugins: readonly string[]; readonly skills: readonly string[] } | null
  /** Non-null only for a flow session: the inline agent and its tools, with the model from `defaults`; `permissionMode` is always `'default'`. `policy` backs the all-tools deny hook. */
  readonly flow: { readonly agent: string; readonly definition: StageAgentDefinition; readonly mcpServer: McpSdkServerConfigWithInstance | null; readonly toolNames: readonly string[]; readonly pauseToolNames: readonly string[]; readonly policy: FlowDecide } | null
  /** The SDK replaces `process.env` with this rather than merging, so a non-null value must already carry the inherited variables. */
  readonly env: Readonly<Record<string, string | undefined>> | null
}

function denyTool(reason: string) {
  return Promise.resolve({ hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: reason } })
}

/** Denies a Bash call that writes a label or an issue body, or pushes with git — the repository allowlist's `Bash(gh *)` would otherwise let a stray instruction through. */
const labelGuardHook = (cwd: string): HookCallback => async (input) => {
  if (input.hook_event_name !== 'PreToolUse' || input.tool_name !== 'Bash') return {}
  const command = typeof input.tool_input === 'object' && input.tool_input !== null && 'command' in input.tool_input ? input.tool_input.command : null
  if (typeof command !== 'string') return {}
  if (labelWriteOf(command) !== null) return denyTool(LABEL_GUARD_MESSAGE)
  if (issueBodyWriteOf(command)) return denyTool(ISSUE_BODY_GUARD_MESSAGE)
  if (gitPushOf(command)) return denyTool(PUSH_GUARD_MESSAGE)
  const bodyFile = prCommentBodyFileOf(command)
  if (bodyFile === null) return {}
  const body = await readTextFile(pathOps.resolveFrom(cwd, bodyFile))
  return body.ok && escalationBodyProblem(body.value) ? denyTool(ESCALATION_BODY_GUARD_MESSAGE) : {}
}

/** The repository's own `settings.json` allow rules auto-approve a tool before `canUseTool` runs, and only a hook deny overrides them. */
const flowPolicyHook = (policy: FlowDecide, pauseToolNames: readonly string[]): HookCallback => async (input) => {
  if (input.hook_event_name !== 'PreToolUse') return {}
  const toolInput = typeof input.tool_input === 'object' && input.tool_input !== null ? (input.tool_input as Record<string, unknown>) : {}
  const decision = policy(input.tool_name, toolInput)
  if (decision.kind === 'deny') return denyTool(decision.message)
  if (decision.kind === 'ask' && pauseToolNames.map(flowToolName).includes(input.tool_name)) return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'ask' as const } }
  return {}
}

function flowOptions(flow: NonNullable<BuildSessionOptionsParams['flow']>, defaults: SessionDefaults): Options {
  return {
    agents: { [flow.agent]: flow.definition },
    agent: flow.agent,
    ...(defaults.model !== null ? { model: defaults.model } : {}),
    ...(flow.mcpServer !== null ? { mcpServers: { [FLOW_MCP_SERVER]: flow.mcpServer } } : {}),
    allowedTools: flow.toolNames.filter((name) => !flow.pauseToolNames.includes(name)).map(flowToolName),
    hooks: { PreToolUse: [{ matcher: '*', hooks: [flowPolicyHook(flow.policy, flow.pauseToolNames)] }] },
  }
}

function stageSettings(stage: NonNullable<BuildSessionOptionsParams['stage']>): NonNullable<Options['settings']> | null {
  const settings = {
    ...(stage.disabledPlugins.length > 0 ? { enabledPlugins: Object.fromEntries(stage.disabledPlugins.map((id) => [id, false])) } : {}),
    ...(stage.agent.selfContained ? { autoCompactWindow: STAGE_AUTO_COMPACT_WINDOW } : {}),
  }
  return Object.keys(settings).length > 0 ? settings : null
}

function stageOptions(stage: NonNullable<BuildSessionOptionsParams['stage']>, cwd: string): Options {
  const settings = stageSettings(stage)
  return {
    agents: { [stage.agent.name]: { ...stage.agent.definition, model: stage.model } },
    agent: stage.agent.name,
    model: stage.model,
    additionalDirectories: [stage.instructionsRoot],
    mcpServers: { [STAGE_MCP_SERVER]: stage.portServer },
    strictMcpConfig: true,
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [labelGuardHook(cwd)] }] },
    skills: [...stage.skills],
    ...(settings !== null ? { settings } : {}),
  }
}

/** `permissionMode` is always explicit, so a `bypassPermissions` default can't silently skip the host prompt. The stage branch never reads `defaults` and never adds `tools:`/`systemPrompt`/`bypassPermissions`/`allowedTools` — `stagePolicy` is the one grant — and loads only the app's own `port` server. */
export function buildSessionOptions(params: BuildSessionOptionsParams): Options {
  const base: Options = {
    cwd: params.cwd,
    pathToClaudeCodeExecutable: params.executablePath,
    persistSession: true,
    includePartialMessages: true,
    permissionMode: params.stage !== null || params.flow !== null ? 'default' : params.defaults.permissionMode,
    canUseTool: params.canUseTool,
    settingSources: [...SETTING_SOURCES],
    ...(params.env !== null ? { env: params.env } : {}),
    ...(params.stage !== null ? stageOptions(params.stage, params.cwd) : params.flow !== null ? flowOptions(params.flow, params.defaults) : params.defaults.model !== null ? { model: params.defaults.model } : {}),
  }

  switch (params.mode.kind) {
    case 'fresh':
      return base
    case 'resume':
      return { ...base, resume: params.mode.sessionId }
    case 'resume-at': {
      const withResume: Options = { ...base, resume: params.mode.sessionId, resumeSessionAt: params.mode.messageUuid }
      return params.mode.resumeDropsTurn === null ? withResume : { ...withResume, resumeDropsTurn: params.mode.resumeDropsTurn }
    }
    case 'fork':
      return { ...base, resume: params.mode.sessionId, forkSession: true }
    case 'fork-at':
      return { ...base, resume: params.mode.sessionId, resumeSessionAt: params.mode.messageUuid, forkSession: true }
  }
}
