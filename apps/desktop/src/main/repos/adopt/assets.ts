// The bundled adoption files, inlined at build time so the builders stay pure.
import approvalCheck from './assets/approval-check.yml?raw'
import artifactsWorkflow from './assets/artifacts.yml?raw'
import permissionsBase from './assets/permissions.base.json'

export { approvalCheck, artifactsWorkflow, permissionsBase }

/** The release tag to pin for an app version, or null for a prerelease or dev build, which pins port's `main`. */
export function releaseRefOf(semver: string): string | null {
  return /^\d+\.\d+\.\d+$/.test(semver) ? `v${semver}` : null
}
