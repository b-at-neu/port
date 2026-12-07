// Pure: whether port has taken a ticket up, and the evidence for it.
import { matchedKeysOf } from '@/utils/labels/vocabulary'

export type TakenUpReason = 'port-marker' | 'pipeline-label' | 'pipeline-record'

interface TakenUpInput {
  readonly labels: readonly string[]
  readonly vocabulary: { readonly labels: readonly { readonly key: string; readonly name: string }[] }
  /** A pipeline record exists for the ticket, which Work on writes when it claims. */
  readonly tracked: boolean
}

/** Precedence: the record, then the marker, then any other display label. `null` is untouched by port. */
export function takenUpReason(input: TakenUpInput): TakenUpReason | null {
  if (input.tracked) return 'pipeline-record'
  const keys = matchedKeysOf(input.labels, input.vocabulary)
  if (keys.includes('port')) return 'port-marker'
  return keys.length > 0 ? 'pipeline-label' : null
}
