// The signed-in account's login, read through `gh` so a write can assign it explicitly.
import type { GitHubWriteContext } from '@/main/github/context'
import { describeGhFailure } from '@/main/github/writes/apply'

export const ACTING_LOGIN_ARGV = ['api', 'user', '--jq', '.login'] as const

export type ActingLogin = { readonly ok: true; readonly login: string } | { readonly ok: false; readonly message: string }

export async function actingLogin(ctx: Pick<GitHubWriteContext, 'ghWrite'>): Promise<ActingLogin> {
  const result = await ctx.ghWrite([...ACTING_LOGIN_ARGV])
  if (!result.ok) return { ok: false, message: `couldn't resolve the signed-in account: ${describeGhFailure(result)}` }
  const login = result.stdout.trim()
  return login === '' ? { ok: false, message: "couldn't resolve the signed-in account: gh returned no login" } : { ok: true, login }
}
