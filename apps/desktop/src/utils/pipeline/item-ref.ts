// Pure: the identity of an issue or pull request across vendors — a kind plus a number.
import type { ItemRef } from '@/types/tracker'

export function refKey(ref: ItemRef): string {
  return `${ref.kind}:${String(ref.number)}`
}

export function sameRef(a: ItemRef, b: ItemRef): boolean {
  return a.kind === b.kind && a.number === b.number
}
