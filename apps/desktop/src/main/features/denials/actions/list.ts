import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const denialsList = defineAction({
  name: 'denials.list',
  kind: 'query',
  input: noInput,
  run: async (ctx) => {
    await ctx.stores.denialLedger.ready
    return ctx.stores.denialLedger.read()
  },
})
