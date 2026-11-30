import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { linearStatus } from '@/main/features/linear/resolve'

export const linearStatusAction = defineAction({ name: 'linear.status', kind: 'query', input: noInput, run: (ctx) => linearStatus(ctx) })
