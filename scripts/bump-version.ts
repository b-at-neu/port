// Port's own release bump: `node scripts/bump-version.ts <semver>`. Refuses before writing anything when the bump level contradicts the migration table.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '#lib/files.ts';
import { message } from '#lib/errors.ts';
import type { MigrationKey } from '#lib/port-version.ts';
import { PIN, PIN_FILES, bumpRefusal, portVersionOf, withManifestVersion, withPortVersion } from '#lib/port-version.ts';

const CONFIG_REL = '.claude/port.config.json';
// A JSON copy of each migration's version and kind, because the table itself needs the app's `@/` alias and node_modules.
const KEYS_REL = 'apps/desktop/src/main/repos/config/migration-keys.json';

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

  let keys: MigrationKey[];
  try {
    keys = JSON.parse(readText(KEYS_REL));
  } catch (e) {
    return { refusal: `bump-version: couldn't read ${KEYS_REL}: ${message(e)}` };
  }
  const refusal = bumpRefusal(String(config.portVersion), next, keys);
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
    if (updated === null) return `bump-version: ${rel} is not a manifest with a string version`;
    if (updated !== text) writes.set(rel, updated);
    return null;
  };

  for (const rel of versionFiles as string[]) {
    const problem = stage(rel, (text) => withManifestVersion(text, next));
    if (problem) return { refusal: problem };
  }
  for (const rel of PIN_FILES) {
    const problem = stage(rel, (text) => withPortVersion(text, majorMinor));
    if (problem) return { refusal: problem };
  }
  for (const dir of readdirSync(join(root, 'evals'))) {
    const rel = `evals/${dir}/case.yaml`;
    if (!existsSync(join(root, rel)) || !new RegExp(PIN.source).test(readText(rel))) continue;
    const problem = stage(rel, (text) => withPortVersion(text, majorMinor));
    if (problem) return { refusal: problem };
  }
  return { writes };
}

function main(next: string | undefined): number {
  if (next === undefined) {
    process.stderr.write("bump-version: usage: node scripts/bump-version.ts <semver>\n");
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
