import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const authStatus = defineAction({
  name: 'auth.status',
  kind: 'query',
  input: noInput,
  run: (ctx) => ctx.identity.status(),
})
