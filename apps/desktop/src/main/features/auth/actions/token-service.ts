import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import type { TokenServiceStatus } from '@/types/token'

export const authTokenService = defineAction({
  name: 'auth.tokenService',
  kind: 'query',
  input: noInput,
  async run(ctx): Promise<TokenServiceStatus> {
    const checkedAt = ctx.clock.now().toISOString()
    const reachable = await ctx.identity.tokenServiceReachable()
    return { reachable, checkedAt }
  },
})
