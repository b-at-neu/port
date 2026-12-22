import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { nonEmptyString } from '@/main/app/schemas'

export const imageFetchAction = defineAction({
  name: 'image.fetch',
  kind: 'query',
  input: z.object({ url: nonEmptyString }),
  run: (ctx, input) => ctx.images(input.url),
})
