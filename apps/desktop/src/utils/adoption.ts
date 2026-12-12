// The adopt form: the values an operator chooses, shared by the renderer and the main-process action that validates them.
import { z } from 'zod'

const nonEmpty = z.string().min(1)

export const adoptFormSchema = z.strictObject({
  repo: z.string().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/),
  tracker: z.enum(['github', 'linear']),
  ticketPrefix: z.string().nullable(),
  integration: nonEmpty,
  production: nonEmpty.nullable(),
  packageManager: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]*$/i)
    .nullable(),
  bootstrap: z.array(nonEmpty),
  checks: z.array(z.strictObject({ run: nonEmpty, fix: z.string().nullable() })),
  modules: z.strictObject({ approvalGate: z.boolean(), release: z.boolean(), scope: z.boolean() }),
})

export type AdoptForm = z.infer<typeof adoptFormSchema>

/** The branch the adoption PR is opened from. */
export const ADOPT_BRANCH = 'port/adopt'

const SAFE_REF = /^[A-Za-z0-9._/-]+$/

export function isSafeRef(name: string): boolean {
  return SAFE_REF.test(name)
}
