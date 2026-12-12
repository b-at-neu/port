// Every string the Queued chips render.

export const QUEUED_TAG = 'Queued'
export const QUEUED_EDIT_TOOLTIP = 'Edit queued message'
export const QUEUED_CANCEL_TOOLTIP = 'Cancel queued message'
export const QUEUED_EDIT_LABEL = 'Edit queued message text'
export const QUEUED_SAVE = 'Save'
export const QUEUED_DISCARD = 'Discard'
export const QUEUED_ALREADY_SENT = 'That message was already sent.'
export const QUEUED_UNKNOWN_SESSION = 'That session is no longer open.'

export function attachmentCount(count: number): string {
  return `+${String(count)} attachment${count === 1 ? '' : 's'}`
}
