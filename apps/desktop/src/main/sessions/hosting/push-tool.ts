// The in-process `push` tool an implement or revise session pushes its commits with.
import { z } from 'zod'
import type { SdkModule } from '@/main/platform/sdk'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { PushRefusal, PushResult } from '@/types/push'

export const PUSH_TOOL = 'mcp__port__push'

export const pushShape = {
  branch: z.string().min(1).describe('The branch to push to, e.g. the ticket\'s branch.'),
}

export type PushBranch = (branch: string) => Promise<PushResult>

const REFUSALS: Record<PushRefusal, (branch: string) => string> = {
  unregistered: () => "This session's repository isn't registered in port, so nothing was pushed.",
  'invalid-branch': (branch) => `\`${branch}\` isn't a valid branch name.`,
  protected: (branch) => `port never pushes to \`${branch}\`. Push to the ticket's branch.`,
  'no-commit': () => 'HEAD has no commit to push.',
  'rebase-in-progress': () => 'A rebase is in progress. Finish or abort it, then push again.',
  'branch-moved': (branch) => `\`${branch}\` has commits this worktree didn't build on. Fetch it, rebase onto it, then push again.`,
}

function messageOf(result: PushResult): string {
  switch (result.kind) {
    case 'pushed':
      return `Pushed ${String(result.commits)} ${result.commits === 1 ? 'commit' : 'commits'} to \`${result.branch}\`. HEAD is now \`${result.sha}\`.`
    case 'up-to-date':
      return `\`${result.branch}\` is already up to date at \`${result.sha}\`.`
    case 'unsynced':
      return `Pushed \`${result.sha}\`, but this checkout couldn't be updated. Run \`git fetch origin ${result.branch}\`, then \`git reset --soft ${result.sha}\`.`
    case 'refused':
      return REFUSALS[result.reason](result.branch)
    case 'failed':
      return `${result.message}\n\n\`${result.branch}\` wasn't changed.`
  }
}

/** Never throws: every outcome that didn't leave the branch and checkout in step is a tool error. */
export function pushTool(push: PushBranch): (input: { readonly branch: string }) => Promise<ToolResult> {
  return async ({ branch }) => {
    try {
      const result = await push(branch)
      const ok = result.kind === 'pushed' || result.kind === 'up-to-date'
      return { content: [{ type: 'text', text: messageOf(result) }], ...(ok ? {} : { isError: true }) }
    } catch (error) {
      return { content: [{ type: 'text', text: `The push failed: ${error instanceof Error ? error.message : String(error)}` }], isError: true }
    }
  }
}

export function pushToolDefinition(sdk: Pick<SdkModule, 'tool'>, push: PushBranch) {
  const handler = pushTool(push)
  return sdk.tool(
    'push',
    "Pushes this worktree's commits to a branch, signed by GitHub as port's bot, and moves HEAD onto the signed commits. It handles a rebased branch, so no force flag is needed.",
    pushShape,
    async (args) => handler(args),
    { alwaysLoad: true },
  )
}
