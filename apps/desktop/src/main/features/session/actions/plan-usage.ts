import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'

export const sessionPlanUsage = defineAction({ name: 'session.planUsage', kind: 'query', input: noInput, run: (ctx) => ctx.live.hostedStore.planUsage() })
