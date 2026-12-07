// The analyze flow: it reads the repository and writes nothing itself. Its only way to a file is `propose_documents`, which the operator approves before the app writes, commits and opens the pull request.
import { z } from 'zod'
import type { AppContext } from '@/main/app/context'
import { writeDocuments } from '@/main/features/analyze/write'
import type { FlowDefinition, FlowRun } from '@/main/features/flow/definitions'
import type { FlowTool, FlowToolResult } from '@/types/flow'

const HISTORY_DEFAULT = 100
const HISTORY_MAX = 300
const CHURN_TOP = 20

const text = (value: string, isError = false): FlowToolResult => ({ content: [{ type: 'text', text: value }], ...(isError ? { isError } : {}) })

/** Most-churned paths first; a path touched equally often keeps its first-seen order. */
function churnOf(nameOnlyLog: string): string[] {
  const counts = new Map<string, number>()
  for (const line of nameOnlyLog.split('\n')) {
    const path = line.trim()
    if (path !== '') counts.set(path, (counts.get(path) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, CHURN_TOP)
    .map(([path, count]) => `${String(count)} ${path}`)
}

function gitHistory(ctx: AppContext, run: FlowRun): FlowTool {
  return {
    name: 'git_history',
    description: 'Read-only history of this repository: the recent commit subjects and the most-churned paths. Use it instead of running git.',
    shape: { limit: z.number().int().min(1).max(HISTORY_MAX).optional() },
    handler: async (args) => {
      const limit = typeof args['limit'] === 'number' ? Math.min(Math.max(1, Math.trunc(args['limit'])), HISTORY_MAX) : HISTORY_DEFAULT
      const log = await ctx.git(['log', '--oneline', `-${String(limit)}`], run.cwd)
      if (!log.ok) return text("Couldn't read the history.", true)
      const files = await ctx.git(['log', '--name-only', '--format=', `-${String(limit)}`], run.cwd)
      const churn = files.ok ? churnOf(files.stdout) : []
      return text(`${log.stdout.trim()}\n\nMost-churned paths:\n${churn.join('\n')}`)
    },
  }
}

const proposeShape = {
  documents: z
    .array(z.object({ kind: z.enum(['engineering', 'design']), path: z.string().min(1), content: z.string().min(1) }))
    .min(1)
    .max(2),
  report: z.string().min(1),
}

function proposeDocuments(ctx: AppContext, run: FlowRun): FlowTool {
  return {
    name: 'propose_documents',
    description: 'Propose the standards documents. The operator reviews them first; once approved the app writes the files, commits and opens the pull request. Pass the full documents and the report that becomes the pull request body.',
    shape: proposeShape,
    pause: true,
    handler: async (args) => {
      const parsed = z.object(proposeShape).safeParse(args)
      if (!parsed.success) return text('The proposal was not in the expected shape.', true)
      return text(await writeDocuments(ctx, run, parsed.data))
    },
  }
}

export const analyzeDefinition: FlowDefinition = {
  name: 'analyze',
  label: 'Analyze',
  target: 'worktree',
  writePaths: [],
  fenceHint: 'Analyze writes its documents through the review step.',
  tools: (ctx, run) => ({ tools: [gitHistory(ctx, run), proposeDocuments(ctx, run)] }),
}
