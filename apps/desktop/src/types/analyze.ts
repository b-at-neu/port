import type { z } from 'zod'
import type { SessionKey } from '@/types/hosting'
import type { finding, pluginPick, recommendPluginsInput, skillProposal, wrapUpInput } from '@/utils/analyze/schemas'

export type DocKind = 'engineering' | 'design'

export type PluginPick = z.infer<typeof pluginPick>
export type RecommendPluginsInput = z.infer<typeof recommendPluginsInput>
export type SkillProposal = z.infer<typeof skillProposal>
export type Finding = z.infer<typeof finding>
export type WrapUpInput = z.infer<typeof wrapUpInput>

/** What a committed plugin or skill adds to the pull request body, keyed by `id` (plugin) or `name` (skill). */
export type AnalyzeExtra =
  | { readonly kind: 'plugin'; readonly id: string; readonly why: string; readonly surface: PluginPick['surface']; readonly tier: PluginPick['tier']; readonly alwaysOnTokens: number | null }
  | { readonly kind: 'skill'; readonly name: string; readonly archetype: SkillProposal['archetype']; readonly replaced: boolean }

/** One document the analyze agent proposes; `content` still carries its tier markers. */
export interface ProposedDocument {
  readonly kind: DocKind
  readonly path: string
  readonly content: string
}

/** `unset` means `docs.<kind>` is null, `missing` means it is set but the file is not on the integration branch. */
export interface DocState {
  readonly path: string | null
  readonly state: 'unset' | 'missing' | 'present'
  readonly updatedAt: string | null
}

export type AnalyzeStatusReply =
  | { readonly ok: true; readonly engineering: DocState; readonly design: DocState; readonly running: SessionKey | null }
  | { readonly ok: false; readonly message: string }

export type AnalyzeStartReply =
  | { readonly ok: true; readonly sessionKey: SessionKey; readonly reused: boolean }
  | { readonly ok: false; readonly kind: 'repo-unavailable' | 'at-capacity' | 'start-failed' | 'unsafe-path'; readonly reason: string }
