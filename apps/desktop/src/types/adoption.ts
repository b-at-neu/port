// What an adoption builder returns, and what an inspection reports. Types only: the builders live in src/main/repos/adopt/.
import type { AdoptForm } from '@/utils/adoption'
import type { LinearSetupResult } from '@/types/linear'
import type { MigrationKey, PortVersion } from '@/utils/repos'

/** How a built file differs from the repository's current one. */
export type FileChange = 'create' | 'edit' | 'none'

/** A built file with a one-line summary for the confirm dialog, or the reason it could not be built. */
export type FileBuild =
  | { readonly ok: true; readonly path: string; readonly content: string; readonly change: FileChange; readonly summary: string }
  | { readonly ok: false; readonly path: string; readonly reason: string }

/** The settings merge also reports how many permission rules it added and how many of the repository's own it kept. */
export type SettingsBuild =
  | { readonly ok: true; readonly path: string; readonly content: string; readonly change: FileChange; readonly summary: string; readonly added: number; readonly removed: number; readonly kept: number }
  | { readonly ok: false; readonly path: string; readonly reason: string }

export interface PendingMigration {
  readonly version: MigrationKey
  readonly kind: 'additive' | 'breaking'
  readonly summary: string
}

export type AdoptionStatus =
  | { readonly kind: 'unmanaged' }
  | { readonly kind: 'behind'; readonly repoVersion: PortVersion; readonly appVersion: PortVersion; readonly required: boolean; readonly migrations: readonly PendingMigration[] }
  | { readonly kind: 'current'; readonly version: PortVersion }
  | { readonly kind: 'ahead'; readonly repoVersion: PortVersion; readonly appVersion: PortVersion }

/** The adopt form with `repo` null when origin isn't a GitHub remote. */
export type AdoptPrefill = Omit<AdoptForm, 'repo'> & { readonly repo: string | null }

/** Text at origin/HEAD, null when the file is absent. */
export interface AdoptionExisting {
  readonly settings: string | null
  readonly gitignore: string | null
  readonly approvalCheck: string | null
  readonly artifactsWorkflow: string | null
}

export interface AdoptionInspection {
  readonly status: AdoptionStatus
  readonly appVersion: PortVersion
  /** The default branch with no `origin/` prefix. */
  readonly defaultBranch: string
  readonly prefill: AdoptPrefill
  /** Null when GitHub couldn't say. */
  readonly protectedMergeBranch: boolean | null
  /** Display names; null when unreadable. */
  readonly labels: { readonly existing: readonly string[]; readonly missing: readonly string[] } | null
  /** Null when no team was asked for. */
  readonly linear: LinearSetupResult | null
  readonly existing: AdoptionExisting
  /** Why a GitHub-sourced field is null. */
  readonly githubProblem: string | null
}

/** What an adoption attempt created in the tracker, which is never rolled back. */
export interface AdoptCreated {
  /** Names created on GitHub this attempt. */
  readonly githubLabels: readonly string[]
  /** State and label names created in Linear this attempt. */
  readonly linear: readonly string[]
}

export type AdoptResult =
  | { readonly kind: 'proposed' | 'already-proposed'; readonly number: number; readonly url: string; readonly created: AdoptCreated; readonly linear: LinearSetupResult | null }
  /** Nothing was written. */
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed'; readonly step: 'read' | 'labels' | 'linear' | 'ticket' | 'commit' | 'pr'; readonly message: string; readonly created: AdoptCreated }

/** `refused` and `unreadable` create nothing; `failed` keeps the labels created before the one that failed. */
export type CreateLabelsResult =
  | { readonly ok: true; readonly created: readonly string[] }
  | { readonly ok: false; readonly kind: 'refused' | 'unreadable' | 'failed'; readonly message: string; readonly created: readonly string[] }

export type OpenConfigResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly kind: 'not-registered' }
  | { readonly ok: false; readonly kind: 'missing'; readonly path: string }
  | { readonly ok: false; readonly kind: 'open-failed'; readonly message: string }

export type AdoptionInspectionReply =
  | { readonly ok: true; readonly inspection: AdoptionInspection }
  | { readonly ok: false; readonly kind: 'unlistable' | 'not-registered' | 'uninspectable' | 'unreadable'; readonly message: string }
