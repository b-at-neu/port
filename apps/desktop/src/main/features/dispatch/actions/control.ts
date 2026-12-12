import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { resolveDispatchControl } from '@/main/dispatch/resolve'
import { RUN_COMMANDS } from '@/types/dispatch'

/** Run, drain, pause or take over from the terminal cockpit, scoped to one repository. */
export const dispatchControl = defineAction({
  name: 'dispatch.control',
  kind: 'mutation',
  input: z.object({ command: z.enum(RUN_COMMANDS), repoId }),
  run: (ctx, input) => resolveDispatchControl(ctx, input),
})
