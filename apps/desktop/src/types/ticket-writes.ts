// Renderer-safe contract for the ticket writes a flow session can make: create, link, block and update.
import type { GitHubRepoRef } from '@/types/github'
import type { LinearSetupSubject } from '@/types/linear'
import type { GhWriteFailureKind, OwnershipKind } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

/** Where a ticket write lands and where its audit line and scratch file go. */
export interface TicketWriteTarget {
  readonly repo: GitHubRepoRef
  readonly repoId: RepoId
  readonly repoRoot: string
  readonly auditDir: string
  readonly scratchDir: string
}

export interface CreateTicketParams {
  readonly target: TicketWriteTarget
  readonly title: string
  readonly body: string
  /** Main-process only: files the ticket on this Linear team although the repository is not registered yet. */
  readonly linear?: LinearSetupSubject
  /** Main-process only: assigns the new ticket to the account port acts as. */
  readonly assignSelf?: true
}

/** At least one of `title` and `body` is non-null. */
export interface UpdateTicketParams {
  readonly target: TicketWriteTarget
  readonly number: number
  readonly title: string | null
  readonly body: string | null
}

export interface LinkParentParams {
  readonly target: TicketWriteTarget
  readonly parent: number
  readonly child: number
}

export interface BlockedByParams {
  readonly target: TicketWriteTarget
  readonly blocked: number
  readonly by: number
}

/** Why port refuses to rewrite a ticket. `unverifiable` fails closed: a body overwrite cannot be undone. */
export type TakenUpRefusal =
  | { readonly kind: 'port-marker'; readonly label: string }
  | { readonly kind: 'pipeline-label'; readonly label: string }
  | { readonly kind: 'pipeline-record' }
  | { readonly kind: 'unverifiable'; readonly message: string }

export type TicketWriteResult =
  | { readonly ok: true; readonly number: number; readonly url: string | null }
  | { readonly ok: false; readonly kind: 'taken-up'; readonly reason: TakenUpRefusal }
  /** Create only: the call may have landed, but its key could not be read back. */
  | { readonly ok: false; readonly kind: 'may-exist'; readonly message: string }
  | { readonly ok: false; readonly kind: 'not-found'; readonly number: number }
  /** A pull request target, a self-link, an empty title, or an update with nothing to change. */
  | { readonly ok: false; readonly kind: 'invalid'; readonly message: string }
  | { readonly ok: false; readonly kind: 'ownership-unreadable'; readonly path: string; readonly message: string }
  | { readonly ok: false; readonly kind: 'owned-by-terminal'; readonly path: string; readonly since: string }
  | { readonly ok: false; readonly kind: 'failed'; readonly classification: GhWriteFailureKind; readonly message: string }

export type TicketWriteAction = 'ticket-create' | 'ticket-update' | 'ticket-link-parent' | 'ticket-block'

/** One line per ticket write attempt. The body is audited by byte length, never its text. */
export interface TicketAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: TicketWriteAction
  readonly number: number | null
  /** The second ticket of a link or block: the parent, or the blocker. */
  readonly related: number | null
  /** The rendered key (a number key or `ENG-12`), so the renderer never needs the prefix. */
  readonly key: string | null
  readonly relatedKey: string | null
  readonly bodyBytes: number | null
  readonly titleChanged: boolean
  readonly ownership: OwnershipKind
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'refused' | 'uncertain' | 'failed'
  readonly failure: string | null
  /** The refusal's own text, for a `taken-up` result. */
  readonly refusal: TakenUpRefusal | null
}

/** A vendor write's result with the call that ran, which the audit line records. */
export interface VendorTicketWrite {
  readonly result: TicketWriteResult
  readonly call: readonly string[] | null
}
