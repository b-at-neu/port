import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { clearLinearKey } from '@/main/features/linear/resolve'

export const linearClear = defineAction({ name: 'linear.clear', kind: 'mutation', input: noInput, run: (ctx) => clearLinearKey(ctx) })
