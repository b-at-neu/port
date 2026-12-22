import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const authSignOut = defineAction({
  name: 'auth.signOut',
  kind: 'mutation',
  input: noInput,
  run: (ctx) => ctx.identity.signOut(),
})
