// The one place a version and a build commit become display text — every version surface renders this, never its own concatenation.

/** `'<version> · <commit>'` only for a non-release build with a non-empty `commit`; `version` unchanged otherwise. */
export function formatAppVersion(version: string, commit: string | null, releaseBuild: boolean): string {
  if (!releaseBuild && commit !== null && commit.length > 0) {
    return `${version} · ${commit}`
  }
  return version
}
