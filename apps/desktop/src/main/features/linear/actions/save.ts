import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { saveLinearKey } from '@/main/features/linear/resolve'

export const linearSave = defineAction({
  name: 'linear.save',
  kind: 'mutation',
  input: z.strictObject({ apiKey: z.string().trim().min(1).max(200).regex(/^\S+$/) }),
  run: (ctx, input) => saveLinearKey(ctx, input.apiKey),
})
