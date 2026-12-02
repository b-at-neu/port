// The inspection `repos.inspectAdoption` answers for the unmanaged `acme/gizmos`: its default branch has no port config, and 3 of the 7 labels already exist.
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { AdoptionInspectionReply } from '@/types/adoption'
import type { RepoId } from '@/utils/repos'
import { GIZMOS_ID } from './repos'

const LABEL_NAMES = resolveDisplayVocabulary({}).labels.map((label) => label.name)

export function fixtureInspectionFor(repoId: RepoId): AdoptionInspectionReply {
  if (repoId !== GIZMOS_ID) return { ok: false, kind: 'uninspectable', message: 'Not available in fixture mode.' }
  return {
    ok: true,
    inspection: {
      status: { kind: 'unmanaged' },
      appVersion: '0.1',
      defaultBranch: 'dev',
      prefill: {
        repo: 'acme/gizmos',
        tracker: 'github',
        ticketPrefix: null,
        integration: 'dev',
        production: 'main',
        packageManager: 'pnpm',
        bootstrap: ['pnpm install'],
        checks: [
          { run: 'pnpm lint', fix: null },
          { run: 'pnpm test', fix: null },
        ],
        modules: { approvalGate: true, release: true, scope: true },
      },
      protectedMergeBranch: false,
      labels: { existing: LABEL_NAMES.slice(0, 3), missing: LABEL_NAMES.slice(3) },
      linear: null,
      existing: { settings: null, gitignore: null, approvalCheck: null, artifactsWorkflow: null, trackerScript: null },
      githubProblem: null,
    },
  }
}
