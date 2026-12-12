// Port's own release bump: `node scripts/bump-version.ts <semver>`. Refuses before writing anything when the bump level contradicts a pending `next` migration, then resolves `next` and writes every version file and pin.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '#lib/files.ts';
import { message } from '#lib/errors.ts';
import type { MigrationKey } from '#lib/port-version.ts';
import {
  MIGRATION_KEYS_JSON,
  MARKETPLACE,
  MIGRATION_SOURCES,
  PIN,
  PIN_FILES,
  PLUGIN_TOOL,
  bumpRefusal,
  portVersionOf,
  withManifestVersion,
  withMarketplaceRef,
  withNextMarkerCleared,
  withNextResolved,
  withPortVersion,
} from '#lib/port-version.ts';

const CONFIG_REL = '.claude/port.config.json';

type Plan = { writes: Map<string, string> } | { refusal: string };

function readText(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

function plan(next: string): Plan {
  let config: any;
  try {
    config = JSON.parse(readText(CONFIG_REL));
  } catch (e) {
    return { refusal: `bump-version: couldn't read ${CONFIG_REL}: ${message(e)}` };
  }
  const versionFiles: unknown = config?.release?.versionFiles;
  if (!Array.isArray(versionFiles) || versionFiles.length === 0) return { refusal: `bump-version: ${CONFIG_REL} lists no release.versionFiles` };

  let current: string;
  try {
    current = JSON.parse(readText(versionFiles[0] as string)).version;
  } catch (e) {
    return { refusal: `bump-version: couldn't read the current version from ${String(versionFiles[0])}: ${message(e)}` };
  }
  let keys: MigrationKey[];
  try {
    // A JSON copy of each migration's version and kind, because the table itself needs the app's `@/` alias and node_modules.
    keys = JSON.parse(readText(MIGRATION_KEYS_JSON));
  } catch (e) {
    return { refusal: `bump-version: couldn't read ${MIGRATION_KEYS_JSON}: ${message(e)}` };
  }
  const refusal = bumpRefusal(String(current), next, keys);
  if (refusal) return { refusal };
  const majorMinor = portVersionOf(next)!;

  const writes = new Map<string, string>();
  const stage = (rel: string, build: (text: string) => string | null): string | null => {
    let text: string;
    try {
      text = readText(rel);
    } catch (e) {
      return `bump-version: couldn't read ${rel}: ${message(e)}`;
    }
    const updated = build(text);
    if (updated === null) return `bump-version: ${rel} is not in the shape the bump expects`;
    if (updated !== text) writes.set(rel, updated);
    return null;
  };

  const steps: [string, (text: string) => string | null][] = [
    ...(versionFiles as string[]).map((rel): [string, (text: string) => string | null] => [rel, (text) => withManifestVersion(text, next)]),
    [MARKETPLACE, (text) => withMarketplaceRef(text, next)],
    ...PIN_FILES.map((rel): [string, (text: string) => string | null] => [rel, (text) => withPortVersion(text, majorMinor)]),
    [MIGRATION_KEYS_JSON, (text) => withNextResolved(text, majorMinor, true)],
    ...MIGRATION_SOURCES.map((rel): [string, (text: string) => string | null] => [rel, (text) => withNextResolved(text, majorMinor, false)]),
    [PLUGIN_TOOL, withNextMarkerCleared],
  ];
  for (const dir of readdirSync(join(root, 'evals'))) {
    const rel = `evals/${dir}/case.yaml`;
    if (existsSync(join(root, rel)) && new RegExp(PIN.source).test(readText(rel))) steps.push([rel, (text) => withPortVersion(text, majorMinor)]);
  }
  for (const [rel, build] of steps) {
    const problem = stage(rel, build);
    if (problem) return { refusal: problem };
  }
  return { writes };
}

function main(next: string | undefined): number {
  if (next === undefined) {
    process.stderr.write('bump-version: usage: node scripts/bump-version.ts <semver>\n');
    return 1;
  }
  const result = plan(next);
  if ('refusal' in result) {
    process.stderr.write(`${result.refusal}\n`);
    return 1;
  }
  for (const [rel, text] of result.writes) {
    writeFileSync(join(root, rel), text);
    process.stdout.write(`WROTE ${rel}\n`);
  }
  return 0;
}

process.exitCode = main(process.argv[2]);
