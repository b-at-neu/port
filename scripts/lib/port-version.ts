// Pure rules for port's own release bump: the bump-level guard and the text rewrites. No I/O.
export interface MigrationKey {
  readonly version: string;
  readonly kind: string;
}

const RELEASE = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const MAJOR_MINOR = /^(\d+)\.(\d+)$/;

export interface Release {
  major: number;
  minor: number;
  patch: number;
}

export function parseRelease(semver: string): Release | null {
  const m = RELEASE.exec(semver);
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null;
}

export function portVersionOf(semver: string): string | null {
  const r = parseRelease(semver);
  return r ? `${r.major}.${r.minor}` : null;
}

/** Numeric `major.minor` comparison; `null` when either side is unparseable. */
function compareMajorMinor(a: string, b: string): number | null {
  const x = MAJOR_MINOR.exec(a);
  const y = MAJOR_MINOR.exec(b);
  if (!x || !y) return null;
  return Number(x[1]) - Number(y[1]) || Number(x[2]) - Number(y[2]);
}

function isMajor(next: Release, current: string): boolean {
  const m = MAJOR_MINOR.exec(current);
  return next.minor === 0 && next.patch === 0 && m !== null && next.major > Number(m[1]);
}

/** The one-line reason a bump to `next` must not happen, or `null` when it may. */
export function bumpRefusal(currentPortVersion: string, next: string, keys: readonly MigrationKey[]): string | null {
  const release = parseRelease(next);
  if (!release) return `bump-version: '${next}' isn't a semver like 2.0.0`;
  if (!MAJOR_MINOR.test(currentPortVersion)) return 'bump-version: .claude/port.config.json has no major.minor portVersion';
  for (const key of keys) {
    const order = compareMajorMinor(key.version, currentPortVersion);
    if (key.kind === 'breaking' && order !== null && order > 0 && !isMajor(release, currentPortVersion)) {
      return `bump-version: breaking migration ${key.version} is pending, so ${next} must be a major release`;
    }
  }
  return null;
}

export const PIN = /"portVersion":\s*"\d+\.\d+"/g;

/** Rewrites every pin's value and leaves every other byte alone. */
export function withPortVersion(text: string, majorMinor: string): string {
  return text.replace(PIN, `"portVersion": "${majorMinor}"`);
}

/** The manifest re-serialized with `version` set, or `null` for invalid JSON or no string `version`. */
export function withManifestVersion(text: string, semver: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || typeof (parsed as { version?: unknown }).version !== 'string') return null;
  return `${JSON.stringify({ ...parsed, version: semver }, null, 2)}\n`;
}

export const PIN_FILES = ['.claude/port.config.json', 'plugins/port/templates/port.config.json'];

export const isScaffold = (rel: string): boolean => /^evals\/[^/]+\/case\.yaml$/.test(rel);

/** Frozen samples whose pinned value is the thing under test. */
export const FROZEN_PIN_PREFIXES = ['schema/fixtures/', 'apps/desktop/tests/fixtures/port-config/', 'scripts/checks/version-pins.ts'];

export const pinWriteTarget = (rel: string): boolean => PIN_FILES.includes(rel) || isScaffold(rel);
