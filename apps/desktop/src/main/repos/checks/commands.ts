import { commandsSchema } from '@/main/repos/config/schema'

export interface CheckCommands {
  readonly bootstrap: readonly string[]
  readonly checks: readonly { readonly run: string; readonly fix: string | null }[]
}

export type CheckCommandsRead = ({ readonly ok: true } & CheckCommands) | { readonly ok: false; readonly reason: string }

/** The `commands` of the config text a pull request is about to commit. */
export function checkCommandsOf(configText: string): CheckCommandsRead {
  let parsed: unknown
  try {
    parsed = JSON.parse(configText)
  } catch {
    return { ok: false, reason: "the config isn't valid JSON" }
  }
  const commands = typeof parsed === 'object' && parsed !== null && 'commands' in parsed ? parsed.commands : {}
  const result = commandsSchema.safeParse(commands ?? {})
  if (!result.success) return { ok: false, reason: "the config's `commands` aren't valid" }
  return { ok: true, bootstrap: result.data.bootstrap, checks: result.data.checks }
}
