// The one in-process MCP tool every stage session gets: it runs the app's bundled artifacts.mjs, so a stage never needs a repository-allowlisted Bash call to validate an artifact.
import { z } from 'zod'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import type { PathOps } from '@/types/platform'
import type { CommandResult, CommandRunner } from '@/types/platform'

export const STAGE_MCP_SERVER = 'port_app'
export const CHECK_ARTIFACT_TOOL = 'mcp__port_app__check_artifact'

const RUN_TIMEOUT_MS = 120_000

export const artifactShape = {
  kind: z.string().min(1).describe('One of commit, pr-body, review, rebase-required, screenshots.'),
  file: z.string().min(1).describe('The artifact file, relative to the worktree.'),
  issue: z.string().optional().describe('The ticket key, e.g. #12 or ENG-12.'),
  cycle: z.number().int().positive().optional().describe('The review cycle number, for kind review.'),
  out: z.string().optional().describe('Where the screenshots block is written; screenshots only.'),
}

export interface ArtifactInput {
  readonly kind: string
  readonly file: string
  readonly issue?: string | undefined
  readonly cycle?: number | undefined
  readonly out?: string | undefined
}

export type ToolResult = {
  readonly content: { readonly type: 'text'; readonly text: string }[]
  readonly isError?: boolean
}

type ArgvResult = { readonly ok: true; readonly argv: readonly string[] } | { readonly ok: false; readonly message: string }

/** `file` and `out` are checked against `cwd` by `artifactTool`; this only maps the input to the script's argv. */
export function artifactArgv(script: string, input: ArtifactInput): ArgvResult {
  if (input.kind === 'screenshots') {
    if (input.issue === undefined || input.issue === '') return { ok: false, message: 'screenshots needs the issue field' }
    if (input.out === undefined || input.out === '') return { ok: false, message: 'screenshots needs the out field' }
    return { ok: true, argv: [script, 'screenshots', input.file, '--issue', input.issue, '--out', input.out] }
  }
  return {
    ok: true,
    argv: [script, 'check', input.kind, input.file, ...(input.issue !== undefined ? ['--issue', input.issue] : []), ...(input.cycle !== undefined ? ['--cycle', String(input.cycle)] : [])],
  }
}

function text(value: string, isError: boolean): ToolResult {
  return { content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) }
}

/** Never throws: a failure to run is an error result the agent sees, never an approval. */
export function artifactResult(result: CommandResult): ToolResult {
  if (result.ok) return text(result.stdout, false)
  switch (result.kind) {
    case 'nonzero':
      return text(`${result.stdout}${result.stderr}`.trim(), true)
    case 'not-found':
      return text(`${result.command} is not on PATH`, true)
    case 'timeout':
      return text(`the check timed out after ${String(result.timeoutMs)} ms`, true)
    case 'cwd-missing':
      return text(`the worktree ${result.cwd} no longer exists`, true)
    case 'signalled':
      return text(`the check was killed by ${result.signal}`, true)
    case 'output-too-large':
      return text('the check printed more output than allowed', true)
    case 'spawn-failed':
      return text(`the check could not start: ${result.message}`, true)
  }
}

interface ArtifactToolParams {
  readonly run: CommandRunner
  readonly cwd: string
  readonly script: string
  readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom'>
}

/** The tool handler: contains `file` and `out` in the worktree, then runs the script argv-only — no shell, nothing interpolated. */
export function artifactTool(params: ArtifactToolParams): (input: ArtifactInput) => Promise<ToolResult> {
  return async (input) => {
    const escaping = [input.file, input.out].some((path) => path !== undefined && !params.pathOps.contains(params.cwd, params.pathOps.resolveFrom(params.cwd, path)))
    if (escaping) return text('file must be inside this worktree', true)
    const argv = artifactArgv(params.script, input)
    if (!argv.ok) return text(argv.message, true)
    return artifactResult(await params.run('node', argv.argv, { cwd: params.cwd, timeoutMs: RUN_TIMEOUT_MS }))
  }
}

export function createArtifactServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, params: ArtifactToolParams): McpSdkServerConfigWithInstance {
  const handler = artifactTool(params)
  return sdk.createSdkMcpServer({
    name: STAGE_MCP_SERVER,
    tools: [
      sdk.tool(
        'check_artifact',
        'Validates a stage artifact with the app\'s artifacts.mjs. kind is commit (a commit message file), pr-body (a pull request body file), review (a review body file, with cycle), rebase-required, or screenshots (publishes the screenshots JSON, needs issue and out). An error result carries the script\'s own FAIL and expected lines.',
        artifactShape,
        async (args) => handler(args),
      ),
    ],
  })
}
