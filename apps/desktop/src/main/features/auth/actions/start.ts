import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const authStart = defineAction({
  name: 'auth.start',
  kind: 'mutation',
  input: noInput,
  run: (ctx) => ctx.identity.start(),
})
