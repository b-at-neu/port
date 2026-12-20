// Strings for discarding a worktree that holds uncommitted changes and blocks a stage launch.
export const DISCARD_LEFTOVER_LABEL = 'Discard worktree'

export const LEFTOVER_HELP = 'A worktree from an earlier run has uncommitted changes and holds this branch. Discard it and port starts the stage on its next turn.'

export const CHANGES_WARNING = 'Commits already on the branch are kept.'

export const CHANGES_UNREADABLE = "port couldn't list the changes. Discarding still deletes anything uncommitted."

export function discardLeftoverTitle(label: string): string {
  return `Discard the worktree for ${label}?`
}

export function changesLead(folder: string): string {
  return `These uncommitted changes in ${folder} will be deleted and can't be recovered:`
}

export function changesNone(folder: string): string {
  return `${folder} has no uncommitted changes.`
}

export function discardLeftoverPending(label: string): string {
  return `Discarding the worktree for ${label}…`
}

export function discardLeftoverDone(label: string): string {
  return `Discarded the worktree for ${label}. The stage starts on its next turn.`
}

export function discardLeftoverLive(label: string): string {
  return `A session is still using the worktree for ${label}. Stop it, then discard.`
}

export const DISCARD_LEFTOVER_FOREIGN = "port didn't create that worktree, so it won't discard it."

export function discardLeftoverUnknownRepo(label: string): string {
  return `The repository for ${label} is no longer set up, so its worktree wasn't discarded.`
}

export function discardLeftoverFailed(label: string, reason: string): string {
  return `Couldn't discard the worktree for ${label}: ${reason}.`
}
