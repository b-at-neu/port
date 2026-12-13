// The release-notes card's input: the draft the agent proposes. Pure and shared by both processes.
import { z } from 'zod'

const notesObject = z.strictObject({
  notes: z.string().trim().min(1).max(20_000),
})

/** The object's own fields, for the tool declaration. */
export const releaseNotesShape = notesObject.shape

export const releaseNotesInput = notesObject

export type ReleaseNotesInput = z.infer<typeof releaseNotesInput>
