import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { listLinearTeams } from '@/main/features/linear/resolve'

export const linearTeams = defineAction({ name: 'linear.teams', kind: 'query', input: noInput, run: (ctx) => listLinearTeams(ctx) })
