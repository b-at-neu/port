import { describe, expect, it } from 'vitest'
import { versionPillOf } from '@/renderer/pages/repositories/model'
import { BADGE_PILL, upgradeConfirm, upgradeResultToast } from '@/renderer/pages/repositories/upgrade-model'
import type { UpgradeChange, UpgradePlanView, UpgradeResult } from '@/types/upgrade'
import type { CompatibilityState, RepoProblem, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../../../support/repo-config'

const versioned = (state: CompatibilityState, repoVersion: '0.0' | '1.4' | '1.8') => ({ state, repoVersion, appVersion: '1.6' as const })
const problemEntry = (problem: RepoProblem, compatibility?: ReturnType<typeof versioned>): RepositoryEntry => ({ id: 'p' as RepositoryEntry['id'], path: '/p', displayName: 'p', problem, diagnostics: [], ...(compatibility === undefined ? {} : { compatibility }) })

describe('versionPillOf', () => {
  it.each([
    { name: 'ready', entry: readyEntry(), status: 'success' },
    { name: 'upgrade available', entry: readyEntry({ compatibility: versioned('upgrade-available', '1.4') }), status: 'idle' },
    { name: 'upgrade required, legacy', entry: readyEntry({ compatibility: versioned('upgrade-required', '0.0') }), status: 'attention' },
    { name: 'update port', entry: readyEntry({ compatibility: versioned('update-port', '1.8') }), status: 'attention' },
    { name: 'not adopted', entry: problemEntry({ kind: 'not-port-managed', ref: 'origin/dev', carriedBy: [] }), status: 'idle' },
    { name: 'update port beats an invalid config', entry: problemEntry({ kind: 'config-invalid', violations: [] }, versioned('update-port', '1.8')), status: 'attention' },
    { name: 'any other problem', entry: problemEntry({ kind: 'directory-missing' }), status: 'danger' },
  ])('$name', ({ entry, status }) => {
    expect(versionPillOf(entry).status).toBe(status)
  })

  it('names the update-port state even when the config is invalid', () => {
    const pill = versionPillOf(problemEntry({ kind: 'config-invalid', violations: [] }, versioned('update-port', '1.8')))
    expect(pill.label).toBe(versionPillOf(readyEntry({ compatibility: versioned('update-port', '1.8') })).label)
  })
})

describe('BADGE_PILL', () => {
  it.each([
    { badge: 'create', status: 'success' },
    { badge: 'edit', status: 'attention' },
    { badge: 'rename', status: 'attention' },
    { badge: 'delete', status: 'danger' },
  ] as const)('$badge is $status', ({ badge, status }) => {
    expect(BADGE_PILL[badge].status).toBe(status)
  })
})

const label: UpgradeChange = { target: 'label', badge: 'rename', name: 'a', reason: 'r' }
const file: UpgradeChange = { target: 'file', badge: 'edit', name: 'f', reason: 'r' }
const planOf = (...changes: UpgradeChange[]): UpgradePlanView => ({ from: '1.4', to: '1.6', required: false, migrations: [], changes, notes: [], openPr: null })

describe('upgradeConfirm', () => {
  it('names label renames only when the plan has label rows', () => {
    const withLabels = upgradeConfirm(planOf(label, file), 'o/r', 'dev')
    const fileOnly = upgradeConfirm(planOf(file), 'o/r', 'dev')
    expect(withLabels.confirmLabel).not.toBe(fileOnly.confirmLabel)
    expect(withLabels.description).not.toBe(fileOnly.description)
  })
})

describe('upgradeResultToast', () => {
  const open = () => undefined
  const tally = { renamed: 2, created: 0, recoloured: 0, itemsUpdated: 0, deleted: 0 }
  const cases: { name: string; result: UpgradeResult; tone: string; action: boolean }[] = [
    { name: 'proposed', result: { kind: 'proposed', number: 4, url: 'u', labels: null }, tone: 'success', action: true },
    { name: 'already proposed', result: { kind: 'already-proposed', number: 4, url: 'u', labels: null }, tone: 'info', action: true },
    { name: 'refused', result: { kind: 'refused', reason: 'why' }, tone: 'error', action: false },
    { name: 'failed', result: { kind: 'failed', step: 'pr', message: 'm', labels: null }, tone: 'error', action: false },
  ]
  it.each(cases)('$name', ({ result, tone, action }) => {
    const toast = upgradeResultToast(result, 'o/r', open)
    expect(toast.tone).toBe(tone)
    expect(toast.action !== null).toBe(action)
  })

  it('adds the label tally to a failure only when labels changed', () => {
    const changed = upgradeResultToast({ kind: 'failed', step: 'pr', message: 'm', labels: tally }, 'o/r', open)
    const untouched = upgradeResultToast({ kind: 'failed', step: 'pr', message: 'm', labels: { ...tally, renamed: 0 } }, 'o/r', open)
    expect(changed.description).toContain('2 renamed')
    expect(untouched.description).toBe('m')
  })
})
