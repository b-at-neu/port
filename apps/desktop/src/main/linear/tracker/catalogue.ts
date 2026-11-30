// A team's workflow states, the two mirror labels and the viewer, cached briefly so a write does not re-read them.
import { runLinear, type LinearContext, type LinearResult } from '@/main/linear/client'
import { catalogueSchema, TEAM_CATALOGUE } from '@/main/linear/tracker/query'
import type { Platform } from '@/main/platform'
import type { LinearSetupSubject } from '@/types/linear'
import { LABEL_MAP_KEYS } from '@/utils/labels/display'

export const CATALOGUE_TTL_MS = 60_000

interface CatalogueState {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly position: number
}

interface CatalogueLabel {
  readonly id: string
  readonly name: string
  readonly isGroup: boolean
  readonly team: { readonly id: string } | null
}

export interface Catalogue {
  readonly teamId: string
  readonly viewerId: string
  readonly states: readonly CatalogueState[]
  readonly labels: readonly CatalogueLabel[]
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The configured state, matched case-insensitively and never renamed. */
export function stateFor(catalogue: Catalogue, name: string): CatalogueState | undefined {
  return catalogue.states.find((state) => sameName(state.name, name))
}

/** Where a merged ticket lands: the first state of the Completed group. */
export function terminalState(catalogue: Catalogue): CatalogueState | undefined {
  return catalogue.states.filter((state) => state.type === 'completed').sort((a, b) => a.position - b.position)[0]
}

/** A team label wins over a workspace label of the same name; a group cannot go on an issue. */
export function labelId(catalogue: Catalogue, name: string): string | undefined {
  const candidates = catalogue.labels.filter((label) => sameName(label.name, name) && !label.isGroup && (label.team === null || label.team.id === catalogue.teamId))
  return (candidates.find((label) => label.team !== null) ?? candidates[0])?.id
}

export interface CatalogueCache {
  readonly get: (subject: LinearSetupSubject) => Promise<LinearResult<Catalogue>>
  readonly drop: (subject: LinearSetupSubject) => void
}

export function createCatalogueCache(ctx: LinearContext & Pick<Platform, 'clock'>): CatalogueCache {
  const cached = new Map<string, { readonly at: number; readonly catalogue: Catalogue }>()
  return {
    drop: (subject) => {
      cached.delete(subject.ticketPrefix)
    },
    get: async (subject) => {
      const now = ctx.clock.now().getTime()
      const hit = cached.get(subject.ticketPrefix)
      if (hit !== undefined && now - hit.at < CATALOGUE_TTL_MS) return { ok: true, value: hit.catalogue }
      const [port = '', needsYou = ''] = LABEL_MAP_KEYS.map((key) => subject.displayVocabulary.labels.find((label) => label.key === key)?.name)
      const read = await runLinear(ctx, TEAM_CATALOGUE, { key: subject.ticketPrefix, port, needsYou }, catalogueSchema)
      if (!read.ok) return read
      const [team] = read.value.teams.nodes
      if (team === undefined) return { ok: false, kind: 'team-not-found', message: `No Linear team with key ${subject.ticketPrefix} is visible to this API key.` }
      if (team.states.pageInfo.hasNextPage) return { ok: false, kind: 'unparseable', message: `team ${subject.ticketPrefix} has more states than port reads` }
      const catalogue: Catalogue = { teamId: team.id, viewerId: read.value.viewer.id, states: team.states.nodes, labels: read.value.issueLabels.nodes }
      cached.set(subject.ticketPrefix, { at: now, catalogue })
      return { ok: true, value: catalogue }
    },
  }
}
