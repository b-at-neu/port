// The analyze flow's plugin tools: two read tools over the installed marketplaces, a pausing recommendation the operator reviews, and a pausing install that declares one plugin in the branch's `.claude/settings.json`.
import { z } from 'zod'
import type { AppContext } from '@/main/app/context'
import { commitToAnalyzePr } from '@/main/features/analyze/branch'
import { text } from '@/main/features/analyze/result'
import type { FlowRun } from '@/main/features/flow/definitions'
import type { FlowTool } from '@/types/flow'
import { matchCatalog, withPlugin, type CatalogPlugin } from '@/utils/analyze/plugins'
import { pluginPick, recommendPluginsInput, searchPluginsInput } from '@/utils/analyze/schemas'

const SETTINGS_PATH = '.claude/settings.json'
const UPDATE_TIMEOUT_MS = 60_000
const DETAILS_TIMEOUT_MS = 20_000
const DETAILS_MAX_CHARS = 4_000
const MATCHES_MAX = 40

function catalogOf(stdout: string): readonly CatalogPlugin[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return []
  }
  const available = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>)['available'] : undefined
  if (!Array.isArray(available)) return []
  const plugins: CatalogPlugin[] = []
  for (const item of available) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as Record<string, unknown>
    const id = record['pluginId']
    if (typeof id === 'string') plugins.push({ id, description: typeof record['description'] === 'string' ? record['description'] : '' })
  }
  return plugins
}

function searchPlugins(ctx: AppContext, run: FlowRun): FlowTool {
  let refreshed = false
  return {
    name: 'search_plugins',
    description: 'Search the plugins in the marketplaces this machine knows by id and description. Pass a few short terms; returns matching plugin ids with their descriptions.',
    shape: searchPluginsInput.shape,
    handler: async (args) => {
      const parsed = searchPluginsInput.safeParse(args)
      if (!parsed.success) return text('Pass between one and twelve search terms.', true)
      if (!refreshed) {
        refreshed = true
        await ctx.run('claude', ['plugin', 'marketplace', 'update'], { cwd: run.cwd, timeoutMs: UPDATE_TIMEOUT_MS })
      }
      const listed = await ctx.run('claude', ['plugin', 'list', '--available', '--json'], { cwd: run.cwd, timeoutMs: UPDATE_TIMEOUT_MS })
      if (!listed.ok) return text("Couldn't list the marketplace plugins.", true)
      const matches = matchCatalog(catalogOf(listed.stdout), parsed.data.terms).slice(0, MATCHES_MAX)
      return text(matches.length === 0 ? 'No marketplace plugin matches those terms.' : matches.map((plugin) => `${plugin.id}: ${plugin.description}`).join('\n'))
    },
  }
}

function pluginDetails(ctx: AppContext, run: FlowRun): FlowTool {
  const shape = { id: pluginPick.shape.id }
  return {
    name: 'plugin_details',
    description: "What one marketplace plugin ships: its components and what it adds to every session's context. Use it to measure a candidate before recommending it.",
    shape,
    handler: async (args) => {
      const parsed = z.object(shape).safeParse(args)
      if (!parsed.success) return text('Pass a plugin id like name@marketplace.', true)
      const result = await ctx.run('claude', ['plugin', 'details', parsed.data.id], { cwd: run.cwd, timeoutMs: DETAILS_TIMEOUT_MS })
      if (!result.ok) return text(`Couldn't read the details of ${parsed.data.id}.`, true)
      return text(result.stdout.slice(0, DETAILS_MAX_CHARS))
    },
  }
}

function recommendPlugins(): FlowTool {
  return {
    name: 'recommend_plugins',
    description: 'Show the operator the plugins you recommend, with what each is for and what it costs in always-on context. The operator reviews the list; this does not install anything.',
    shape: recommendPluginsInput.shape,
    pause: true,
    handler: (args) => {
      const parsed = recommendPluginsInput.safeParse(args)
      if (!parsed.success) return Promise.resolve(text('The recommendations were not in the expected shape.', true))
      const declared = parsed.data.plugins.filter((plugin) => plugin.declareHere).map((plugin) => plugin.id)
      return Promise.resolve(text(declared.length === 0 ? 'The operator reviewed the recommendations; none are to be declared in this repository.' : `The operator reviewed the recommendations. Call install_plugin once for each of: ${declared.join(', ')}.`))
    },
  }
}

function installPlugin(ctx: AppContext, run: FlowRun): FlowTool {
  return {
    name: 'install_plugin',
    description: "Declare one recommended plugin in this repository's .claude/settings.json on the analyze branch. The operator approves each one first.",
    shape: pluginPick.shape,
    pause: true,
    handler: async (args) => {
      const parsed = pluginPick.safeParse(args)
      if (!parsed.success) return text('The plugin was not in the expected shape.', true)
      const pick = parsed.data
      return text(
        await commitToAnalyzePr(ctx, run, {
          step: 'plugin',
          paths: [SETTINGS_PATH],
          decide: (texts) => {
            const patched = withPlugin(texts[SETTINGS_PATH] ?? null, pick)
            if (!patched.ok) return { ok: false, text: `Couldn't read ${SETTINGS_PATH}: ${patched.message}.` }
            if (!patched.changed) return { ok: false, text: `${pick.id} is already declared in ${SETTINGS_PATH}; nothing was committed.` }
            return {
              ok: true,
              plan: {
                files: [{ path: SETTINGS_PATH, content: patched.text }],
                extras: [{ kind: 'plugin', id: pick.id, why: pick.why, surface: pick.surface, tier: pick.tier, alwaysOnTokens: pick.alwaysOnTokens }],
                message: `#0 declare ${pick.id} plugin from analyze`,
                title: 'Add analyze plugins and skills',
              },
            }
          },
        }),
      )
    },
  }
}

export function pluginTools(ctx: AppContext, run: FlowRun): readonly FlowTool[] {
  return [searchPlugins(ctx, run), pluginDetails(ctx, run), recommendPlugins(), installPlugin(ctx, run)]
}
