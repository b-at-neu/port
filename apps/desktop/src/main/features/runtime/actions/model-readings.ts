import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const runtimeModelReadingsAction = defineAction({
  name: 'runtime.modelReadings',
  kind: 'query',
  input: noInput,
  run: async (ctx) => {
    await ctx.stores.modelReadings.ready
    return ctx.stores.modelReadings.list()
  },
})
