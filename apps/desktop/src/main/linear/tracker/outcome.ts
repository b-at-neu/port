// Linear failures onto the shapes the pipeline already reads: a write outcome, or a failed read.
import type { LinearFailure } from '@/main/linear/client'
import type { PipelineFailureKind } from '@/types/github'
import type { GhWriteFailureKind, WriteOutcome } from '@/types/writes'

type SharedKind = 'unauthenticated' | 'forbidden' | 'rate-limited' | 'network' | 'timeout' | 'output-too-large'

function isShared(kind: LinearFailure['kind']): kind is SharedKind {
  return kind === 'unauthenticated' || kind === 'forbidden' || kind === 'rate-limited' || kind === 'network' || kind === 'timeout' || kind === 'output-too-large'
}

export function writeFailureOf(failure: LinearFailure): Extract<WriteOutcome, { kind: 'write-failed' }> {
  const classification: GhWriteFailureKind = isShared(failure.kind) ? failure.kind : 'unknown'
  return { kind: 'write-failed', classification, stderr: failure.message, reread: null }
}

export function readFailureOf(failure: LinearFailure, fetchedAt: string): { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string; readonly fetchedAt: string } {
  const kind: PipelineFailureKind = isShared(failure.kind) || failure.kind === 'unparseable' ? failure.kind : 'unknown'
  return { ok: false, kind, message: failure.message, fetchedAt }
}
