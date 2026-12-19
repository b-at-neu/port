// Every string the check rows render. No DOM here.
export const CHECKS_NOTE = 'Checks run before every push. When a check fails, its fix runs, then the check runs once more.'
export const RUN_CAPTION = 'Run'
export const FIX_CAPTION = 'Fix'
export const FIX_PLACEHOLDER = 'None'
export const BLANK_RUN = 'Give this check a run command, or remove it.'
export const ADD_CHECK = 'Add check'
export const REMOVE_CHECK = 'Remove check'

export const checkLabel = (n: number): string => `Check ${String(n)}`
export const removeCheckLabel = (n: number): string => `Remove check ${String(n)}`
