// Copy for a stacked ticket: the tag, the merge-order pill and the item pane's note.
import type { RowStack } from '@/types/board'

export function stackedOnLabel(stack: RowStack): string {
  return `Stacked on ${stack.key}`
}

export function stackedOnTooltip(stack: RowStack): string {
  const builds = `Builds on ${stack.key}'s branch.`
  return stack.url === null ? builds : `${builds} Opens ${stack.key} on GitHub.`
}

export function stackedOnPaneLine(stack: RowStack): string {
  return stack.title === null ? stackedOnLabel(stack) : `${stackedOnLabel(stack)} ${stack.title}`
}

export function mergeFirstLabel(stack: RowStack): string {
  const label = `Merge ${stack.key} first`
  return stack.mergeOrder === 'base-needs-you' ? `${label} · it needs you` : label
}

export function mergeFirstNote(stack: RowStack, ownKey: string): string {
  if (stack.mergeOrder === 'base-needs-you') return `${ownKey} is approved, but ${stack.key} must merge first, and ${stack.key} needs you.`
  return `${ownKey} is approved, but it targets ${stack.key}'s branch. Merge ${stack.key} first; GitHub then retargets ${ownKey}.`
}
