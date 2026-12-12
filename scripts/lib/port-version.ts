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

/** A major release above `current`: `X.0.0` with `X` greater than the current major. */
function isMajorAbove(release: Release, current: Release): boolean {
  return release.minor === 0 && release.patch === 0 && release.major > current.major;
}

/** At least a minor above `current`: a higher major, or the same major with a higher minor. */
function isMinorAbove(release: Release, current: Release): boolean {
  return release.major > current.major || (release.major === current.major && release.minor > current.minor);
}

export const NEXT_KEY = 'next';

/** The one-line reason a bump from `currentSemver` to `next` must not happen, or `null` when it may. Only `next` keys constrain the level. */
export function bumpRefusal(currentSemver: string, next: string, keys: readonly MigrationKey[]): string | null {
  const release = parseRelease(next);
  if (!release) return `bump-version: '${next}' isn't a semver like 2.0.0`;
  const current = parseRelease(currentSemver);
  if (!current) return `bump-version: the current version '${currentSemver}' isn't a semver`;
  const pending = keys.filter((key) => key.version === NEXT_KEY);
  if (pending.some((key) => key.kind === 'breaking') && !isMajorAbove(release, current)) {
    return `bump-version: a breaking migration is pending, so ${next} must be a major release above ${currentSemver}`;
  }
  if (pending.some((key) => key.kind === 'additive') && !isMinorAbove(release, current)) {
    return `bump-version: an additive migration is pending, so ${next} must be at least a minor release above ${currentSemver}`;
  }
  return null;
}

/** The plugin's `NEXT` marker for these keys: breaking wins over additive, `null` when none is pending. */
export function nextMarkerOf(keys: readonly MigrationKey[]): 'breaking' | 'additive' | null {
  const pending = keys.filter((key) => key.version === NEXT_KEY);
  if (pending.some((key) => key.kind === 'breaking')) return 'breaking';
  return pending.length > 0 ? 'additive' : null;
}

const NEXT_MARKER = /^(export const NEXT = )(?:'breaking'|'additive'|null);$/m;

/** The marker as written in `plugins/port/tools/config.mjs`, or `undefined` when the line is missing or unreadable. */
export function readNextMarker(text: string): 'breaking' | 'additive' | null | undefined {
  const m = /^export const NEXT = (?:'(breaking|additive)'|(null));$/m.exec(text);
  if (!m) return undefined;
  return m[1] === undefined ? null : (m[1] as 'breaking' | 'additive');
}

/** `text` with the marker set to `null`, or `null` when there is no marker line. */
export function withNextMarkerCleared(text: string): string | null {
  return NEXT_MARKER.test(text) ? text.replace(NEXT_MARKER, '$1null;') : null;
}

const NEXT_KEY_JSON = /"version":\s*"next"/g;
const NEXT_KEY_SOURCE = /\bversion: 'next'/g;

/** Migration-table sources whose `next` keys the bump re-keys, besides `migration-keys.json`. */
export const MIGRATION_SOURCES = ['apps/desktop/src/main/repos/upgrade/legacy.ts'];
export const MARKETPLACE = '.claude-plugin/marketplace.json';
const MARKETPLACE_REF = /"ref":\s*"v\d+\.\d+\.\d+"/g;

/** `text` with each `v<X.Y.Z>` marketplace ref pointing at `semver`, or `null` when there is none. */
export function withMarketplaceRef(text: string, semver: string): string | null {
  return new RegExp(MARKETPLACE_REF.source).test(text) ? text.replace(MARKETPLACE_REF, `"ref": "v${semver}"`) : null;
}

export const PLUGIN_TOOL = 'plugins/port/tools/config.mjs';
export const MIGRATION_KEYS_JSON = 'apps/desktop/src/main/repos/config/migration-keys.json';

/** Every `next` key in a migration source or the keys JSON re-keyed to `majorMinor`. */
export function withNextResolved(text: string, majorMinor: string, json: boolean): string {
  return json ? text.replace(NEXT_KEY_JSON, `"version": "${majorMinor}"`) : text.replace(NEXT_KEY_SOURCE, `version: '${majorMinor}'`);
}

export const hasNextKey = (text: string, json: boolean): boolean => new RegExp((json ? NEXT_KEY_JSON : NEXT_KEY_SOURCE).source).test(text);

export interface ReleaseFacts {
  /** `[path, version]` of each manifest. */
  readonly manifests: readonly (readonly [string, string])[];
  /** `[path, value]` of each `portVersion` pin. */
  readonly pins: readonly (readonly [string, string])[];
  readonly keys: readonly MigrationKey[];
  /** `undefined`: the marker line is unreadable. */
  readonly marker: 'breaking' | 'additive' | null | undefined;
  /** Migration sources that still carry a `next` key. */
  readonly sourcesWithNext: readonly string[];
}

/** Why a pull request into the production branch must not merge: unresolved `next`, a table out of step with the manifest, a stale pin or a pre-release suffix. */
export function releaseViolations(facts: ReleaseFacts): string[] {
  const out: string[] = [];
  const [firstPath, firstVersion] = facts.manifests[0] ?? ['', ''];
  for (const [path, version] of facts.manifests) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) out.push(`${path} version '${version}' is not a plain major.minor.patch (no pre-release suffix)`);
  }
  for (const [path, version] of facts.manifests) {
    if (version !== firstVersion) out.push(`${path} version '${version}' differs from ${firstPath} '${firstVersion}'`);
  }
  const app = portVersionOf(firstVersion);
  if (app === null) return out;
  for (const [path, value] of facts.pins) {
    if (value !== app) out.push(`${path} pins portVersion ${value}, but the manifests are at ${app}`);
  }
  for (const key of facts.keys) {
    if (key.version === NEXT_KEY) {
      out.push(`the migration table still has a \`next\` ${key.kind} entry — run the release bump`);
      continue;
    }
    const order = compareMajorMinor(key.version, app);
    if (order !== null && order > 0) out.push(`migration ${key.version} is above the app version ${app} (above-app)`);
    if (key.kind === 'breaking' && !key.version.endsWith('.0')) out.push(`breaking migration ${key.version} is not keyed to a major (breaking-on-minor)`);
  }
  facts.keys.forEach((key, i) => {
    const previous = facts.keys[i - 1];
    if (previous === undefined || key.version === NEXT_KEY || previous.version === NEXT_KEY) return;
    const order = compareMajorMinor(previous.version, key.version);
    if (order !== null && order >= 0) out.push(`migration ${key.version} follows ${previous.version} (out-of-order)`);
  });
  for (const path of facts.sourcesWithNext) out.push(`${path} still keys a migration \`next\``);
  if (facts.marker === undefined) out.push('plugins/port/tools/config.mjs has no readable NEXT marker');
  else if (facts.marker !== null) out.push(`plugins/port/tools/config.mjs NEXT is '${facts.marker}', expected null`);
  return out;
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
