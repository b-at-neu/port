import type { RepoId } from '@/utils/repos'

// The claim dialog's and the Settings runtime section's repo picker shared the same shape — one definition here, used by both.
export interface ReadyRepo {
  readonly id: RepoId
  readonly repo: string
}
