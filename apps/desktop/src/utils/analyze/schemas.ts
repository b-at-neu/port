// The shapes the analyze flow's plugin, skill and wrap-up tools take, shared by the tool declarations and the interaction narrowers so a card never renders what a tool would have refused.
import { z } from 'zod'

export const PLUGIN_SURFACES = ['mcp', 'lsp', 'hooks', 'skills', 'operator-facing'] as const

const pluginId = z.string().regex(/^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9._-]*$/)

const pluginSource = z
  .discriminatedUnion('source', [
    z.object({ source: z.literal('github'), repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/) }),
    z.object({ source: z.literal('git'), url: z.string().regex(/^https:\/\/\S+$/) }),
  ])
  .nullable()

const pluginProvenance = z.object({ repository: z.string().min(1).max(200), owner: z.string().min(1).max(100), maintained: z.string().min(1).max(200) }).nullable()

export const pluginPick = z
  .object({
    id: pluginId,
    why: z.string().min(1).max(300),
    surface: z.enum(PLUGIN_SURFACES),
    tier: z.enum(['marketplace', 'web']),
    declareHere: z.boolean(),
    alwaysOnTokens: z.number().int().min(0).nullable(),
    source: pluginSource,
    provenance: pluginProvenance,
  })
  .refine((pick) => pick.tier !== 'web' || (pick.source !== null && pick.provenance !== null), { message: 'a web pick needs its source and provenance' })

const searchLine = z.string().min(1).max(200)

export const recommendPluginsInput = z.object({
  search: z.object({ marketplaces: searchLine, claudeAi: searchLine, web: searchLine }),
  plugins: z.array(pluginPick).max(30),
})

export const skillProposal = z.object({
  name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(64),
  archetype: z.enum(['scaffolder', 'auditor']),
  evidence: z.array(z.string().min(1)).min(1).max(10),
  coverage: z.string().min(1).max(400),
  content: z.string().min(1).max(20_000),
})

export const finding = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(256),
  rule: z.string().min(1).max(200),
  paths: z.array(z.string().min(1)).min(1).max(10),
  body: z.string().min(1).max(20_000),
})

export const wrapUpInput = z
  .object({
    summary: z.string().min(1).max(4_000),
    pr: z.object({ number: z.number().int().positive(), url: z.string().min(1) }).nullable(),
    findings: z.array(finding).max(10),
  })
  .refine((input) => new Set(input.findings.map((item) => item.id)).size === input.findings.length, { message: 'finding ids must be unique' })

export const searchPluginsInput = z.object({ terms: z.array(z.string().min(1)).min(1).max(12) })
