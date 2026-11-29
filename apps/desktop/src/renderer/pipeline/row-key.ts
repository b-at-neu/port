import type { RepoId } from '@/utils/repos'

/** The key a ticket member (issue or pull request) is looked up by within one repository. */
export function rowKey(repoId: RepoId, number: number): string {
  return `${repoId}:${String(number)}`
}
