import { z } from 'zod'
import { STAGE_AGENTS } from '@/utils/pipeline/ticket'
import { repoId } from '@/utils/schemas'

const timestamp = z.iso.datetime()

/** The newest hits an entry keeps; its `count` is never capped. */
export const RECENT_HIT_LIMIT = 10

export const denialHitSchema = z.object({
  at: timestamp,
  toolName: z.string(),
  inputSummary: z.string(),
  agent: z.enum(STAGE_AGENTS),
  number: z.int().positive(),
})
export type DenialHit = z.infer<typeof denialHitSchema>

export const denialLedgerEntrySchema = denialHitSchema.extend({
  rule: z.string(),
  count: z.int().min(1),
  firstSeenAt: timestamp,
  lastSeenAt: timestamp,
  /** Newest last. */
  recent: z.array(denialHitSchema),
})
export type DenialLedgerEntry = z.infer<typeof denialLedgerEntrySchema>

export const DENIAL_LEDGER_VERSION = 1

export const denialLedgerFileSchema = z.object({
  version: z.literal(DENIAL_LEDGER_VERSION),
  seededAt: timestamp.nullable(),
  repositories: z.record(repoId, z.record(z.string(), denialLedgerEntrySchema)),
})
export type DenialLedgerFile = z.infer<typeof denialLedgerFileSchema>
