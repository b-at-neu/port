// Creates the missing labels one at a time. An "already exists" reply counts as present, since another run may have created it.
import type { GitHubWriteContext } from '@/main/github/context'
import { describe } from '@/main/github/release'
import { splitRepo } from '@/main/github/writes/apply'

export interface LabelToCreate {
  readonly name: string
  readonly color: string
  readonly description: string
}

export interface CreateLabelsOutcome {
  readonly created: readonly string[]
  readonly calls: string[][]
  readonly failure: { readonly name: string; readonly message: string } | null
}

/** Stops at the first failure other than "already exists". */
export async function createGitHubLabels(ctx: GitHubWriteContext, params: { readonly repo: string; readonly labels: readonly LabelToCreate[] }): Promise<CreateLabelsOutcome> {
  const created: string[] = []
  const calls: string[][] = []
  for (const label of params.labels) {
    const argv = ['label', 'create', label.name, '--repo', params.repo, '--color', label.color, '--description', label.description]
    calls.push(argv)
    const result = await ctx.ghWrite(splitRepo(params.repo), argv)
    if (result.ok) {
      created.push(label.name)
      continue
    }
    const message = describe(result)
    if (/already exists/i.test(message)) continue
    return { created, calls, failure: { name: label.name, message } }
  }
  return { created, calls, failure: null }
}
