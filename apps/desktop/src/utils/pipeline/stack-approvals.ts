import { z } from 'zod'
import { repoId } from '@/utils/schemas'

export const STACK_APPROVALS_VERSION = 1

/** Repository to ticket number to the base pull request's ticket the operator approved stacking on. */
export const stackApprovalsFileSchema = z.object({
  version: z.literal(STACK_APPROVALS_VERSION),
  repositories: z.record(repoId, z.record(z.string(), z.int().positive())),
})
export type StackApprovalsFile = z.infer<typeof stackApprovalsFileSchema>

export function emptyStackApprovals(): StackApprovalsFile {
  return { version: STACK_APPROVALS_VERSION, repositories: {} }
}
