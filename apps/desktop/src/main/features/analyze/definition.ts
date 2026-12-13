// The analyze flow: it reads the repository and writes nothing itself. Its only ways to a file are `propose_documents`, `install_plugin` and `propose_skill`, each approved by the operator before the app commits, and `wrap_up` files the findings the operator picks as tickets.
import { z } from 'zod'
import type { AppContext } from '@/main/app/context'
import { fileFindings } from '@/main/features/analyze/findings'
import { pluginTools } from '@/main/features/analyze/plugins'
import { text } from '@/main/features/analyze/result'
import { skillTools } from '@/main/features/analyze/skills'
import { writeDocuments } from '@/main/features/analyze/write'
import type { FlowDefinition, FlowRun } from '@/main/features/flow/definitions'
import type { FlowTool } from '@/types/flow'
import { wrapUpInput } from '@/utils/analyze/schemas'

const HISTORY_DEFAULT = 100
const HISTORY_MAX = 300
const CHURN_TOP = 20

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
    description: 'Read-only history of this repository: the recent commit subjects and the most-churned paths, optionally only since a commit (the last analyze).',
    shape: { limit: z.number().int().min(1).max(HISTORY_MAX).optional(), since: z.string().regex(/^[0-9a-f]{7,40}$/).optional() },
    handler: async (args) => {
      const limit = typeof args['limit'] === 'number' ? Math.min(Math.max(1, Math.trunc(args['limit'])), HISTORY_MAX) : HISTORY_DEFAULT
      const since = typeof args['since'] === 'string' && /^[0-9a-f]{7,40}$/.test(args['since']) ? [`${args['since']}..HEAD`] : []
      const log = await ctx.git(['log', '--oneline', `-${String(limit)}`, ...since], run.cwd)
      if (!log.ok) return text("Couldn't read the history.", true)
      const files = await ctx.git(['log', '--name-only', '--format=', `-${String(limit)}`, ...since], run.cwd)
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

const wrapUpShape = { ...wrapUpInput.shape, picked: z.array(z.string()).optional() }

function wrapUp(ctx: AppContext, run: FlowRun): FlowTool {
  return {
    name: 'wrap_up',
    description: 'End the run: pass your summary, the analyze pull request if one was opened, and any findings worth a ticket. The operator picks which findings to file; the app files them and the result comes back here.',
    shape: wrapUpShape,
    pause: true,
    handler: async (args) => {
      const parsed = wrapUpInput.safeParse(args)
      if (!parsed.success) return text('The wrap-up was not in the expected shape.', true)
      const picked = Array.isArray(args['picked']) ? args['picked'].filter((id): id is string => typeof id === 'string') : []
      return text(await fileFindings(ctx, run, parsed.data, picked))
    },
  }
}

export const analyzeDefinition: FlowDefinition = {
  name: 'analyze',
  label: 'Analyze',
  target: 'worktree',
  writePaths: [],
  fenceHint: 'Analyze writes its documents, plugins and skills through the review steps.',
  builtInTools: ['WebSearch', 'WebFetch'],
  tools: (ctx, run) => ({ tools: [gitHistory(ctx, run), ...pluginTools(ctx, run), ...skillTools(ctx, run), proposeDocuments(ctx, run), wrapUp(ctx, run)] }),
}
