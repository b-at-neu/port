// The analyze flow's four review cards as pending interactions on a session that would otherwise look like the documents one.
import type { HostedSessionSnapshot, PendingPermission, SessionKey } from '@/types/hosting'
import type { PendingInteraction } from '@/utils/hosting/controls'

export const PLUGINS_KEY = 'fixture-session-plugins' as SessionKey
export const PLUGIN_INSTALL_KEY = 'fixture-session-plugin-install' as SessionKey
export const SKILL_KEY = 'fixture-session-skill' as SessionKey
export const WRAP_UP_KEY = 'fixture-session-wrap-up' as SessionKey

const PICK = {
  id: 'typescript-lsp@claude-plugins-official',
  why: 'The repository is TypeScript-only and agents otherwise edit without type information.',
  surface: 'lsp',
  tier: 'marketplace',
  declareHere: true,
  alwaysOnTokens: 320,
  source: null,
  provenance: null,
} as const

const WEB_PICK = {
  id: 'db-explorer@acme-tools',
  why: 'Agents keep guessing column names; an MCP server reads the schema instead.',
  surface: 'mcp',
  tier: 'web',
  declareHere: false,
  alwaysOnTokens: null,
  source: { source: 'github', repo: 'acme/db-explorer' },
  provenance: { repository: 'acme/db-explorer', owner: 'acme (organisation)', maintained: 'last commit three weeks ago' },
} as const

const SKILL_CONTENT = '---\nname: scaffold-server-action\ndescription: Use when adding a server action to this repository.\nallowed-tools: Read, Grep, Glob, Write, Edit\n---\n\n# Scaffold a server action\n\n- Declare the input with zod beside the action (`main/features/session/actions/plan-answer.ts`).\n- Register it in `main/app/router.ts`.\n'

const CARDS: readonly { readonly key: SessionKey; readonly title: string; readonly toolName: string; readonly interaction: PendingInteraction }[] = [
  {
    key: PLUGINS_KEY,
    title: 'Analyze Widgets plugins',
    toolName: 'mcp__port_flow__recommend_plugins',
    interaction: {
      kind: 'plugins',
      input: {
        search: { marketplaces: 'Searched typescript, lsp and sql in two marketplaces.', claudeAi: 'No connector matched.', web: 'Searched the web for a schema-reading MCP server.' },
        plugins: [PICK, WEB_PICK],
      },
    },
  },
  { key: PLUGIN_INSTALL_KEY, title: 'Analyze Widgets install', toolName: 'mcp__port_flow__install_plugin', interaction: { kind: 'plugin-install', pick: PICK } },
  {
    key: SKILL_KEY,
    title: 'Analyze Widgets skill',
    toolName: 'mcp__port_flow__propose_skill',
    interaction: {
      kind: 'skill',
      proposal: {
        name: 'scaffold-server-action',
        archetype: 'scaffolder',
        evidence: ['main/features/session/actions/plan-answer.ts', 'main/features/session/actions/picks-answer.ts', 'main/features/session/actions/question-answer.ts'],
        coverage: 'No plugin scaffolds this and no check enforces the layout.',
        content: SKILL_CONTENT,
      },
    },
  },
  {
    key: WRAP_UP_KEY,
    title: 'Analyze Widgets wrap-up',
    toolName: 'mcp__port_flow__wrap_up',
    interaction: {
      kind: 'wrap-up',
      input: {
        summary: 'Opened the standards pull request, declared one plugin and generated one skill.\n\nTwo patterns were left inconsistent and are worth a ticket each.',
        pr: { number: 12, url: 'https://github.com/acme/widgets/pull/12' },
        findings: [
          { id: 'f1', title: 'Settle on one date formatter', rule: 'One way to format dates', paths: ['src/utils/dates.ts', 'src/ui/clock.tsx'], body: 'Two helpers format dates differently.' },
          { id: 'f2', title: 'Move copy beside its screen', rule: 'Copy lives in copy.ts', paths: ['src/ui/billing.tsx'], body: 'Billing screen inlines its strings.' },
        ],
      },
    },
  },
]

/** One session per card, cloned from `documents` so everything but the pending interaction matches it. */
export function analyzeCardSnapshots(documents: HostedSessionSnapshot): readonly HostedSessionSnapshot[] {
  const [permission] = documents.pendingPermissions
  if (permission === undefined) return []
  return CARDS.map((card): HostedSessionSnapshot => {
    const pending: PendingPermission = { ...permission, permissionId: `${card.key}-permission`, toolName: card.toolName, interaction: card.interaction }
    return { ...documents, sessionKey: card.key, claudeSessionId: `${card.key}-claude`, title: card.title, pendingPermissions: [pending] }
  })
}
