// The upgrade plan the fixture app shows: a legacy repository with every badge, and a file-only plan.
import type { UpgradePlanReply } from '@/types/upgrade'
import type { RepoId } from '@/utils/repos'
import { GADGETS_ID, SPROCKETS_ID } from './repos'

const SPROCKETS_PLAN: UpgradePlanReply = {
  ok: true,
  plan: {
    from: '0.0',
    to: '1.6',
    required: true,
    migrations: [],
    changes: [
      { target: 'label', badge: 'rename', name: 'ready-for-plan', reason: 'Renamed to port:plan' },
      { target: 'label', badge: 'rename', name: 'ready-for-impl', reason: 'Renamed to port:implement' },
      { target: 'label', badge: 'create', name: 'port:held', reason: 'New in 1.6' },
      { target: 'label', badge: 'delete', name: 'wip', reason: 'No longer used' },
      { target: 'file', badge: 'edit', name: '.claude/port.config.json', reason: 'Adds portVersion 1.6' },
    ],
    notes: ['Kept the custom label “triage”.'],
    openPr: null,
  },
}

const GADGETS_PLAN: UpgradePlanReply = {
  ok: true,
  plan: {
    from: '1.4',
    to: '1.6',
    required: false,
    migrations: [],
    changes: [{ target: 'file', badge: 'edit', name: '.claude/port.config.json', reason: 'Sets portVersion to 1.6' }],
    notes: [],
    openPr: null,
  },
}

export function fixtureUpgradePlanFor(repoId: RepoId): UpgradePlanReply {
  if (repoId === SPROCKETS_ID) return SPROCKETS_PLAN
  if (repoId === GADGETS_ID) return GADGETS_PLAN
  return { ok: false, kind: 'refused', message: 'Nothing to upgrade here.' }
}
