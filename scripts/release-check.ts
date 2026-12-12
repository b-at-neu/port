// The strict release check: `node scripts/release-check.ts`. CI runs it only on pull requests into the production branch; the regular checks accept an unresolved `next`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '#lib/files.ts';
import { message } from '#lib/errors.ts';
import type { MigrationKey } from '#lib/port-version.ts';
import { MIGRATION_KEYS_JSON, MIGRATION_SOURCES, PIN, PIN_FILES, PLUGIN_TOOL, hasNextKey, readNextMarker, releaseViolations } from '#lib/port-version.ts';

const read = (rel: string): string => readFileSync(join(root, rel), 'utf8');
const pinsIn = (text: string): string[] => [...text.matchAll(new RegExp(PIN.source, 'g'))].map((m) => /"(\d+\.\d+)"$/.exec(m[0])![1]);

function main(): number {
  try {
    const config = JSON.parse(read('.claude/port.config.json'));
    const versionFiles: string[] = config.release.versionFiles;
    const manifests = versionFiles.map((rel): [string, string] => [rel, String(JSON.parse(read(rel)).version)]);
    const pinFiles = [...PIN_FILES];
    for (const dir of readdirSync(join(root, 'evals'))) {
      const rel = `evals/${dir}/case.yaml`;
      if (existsSync(join(root, rel)) && pinsIn(read(rel)).length > 0) pinFiles.push(rel);
    }
    const pins = pinFiles.flatMap((rel) => pinsIn(read(rel)).map((value): [string, string] => [rel, value]));
    const keys: MigrationKey[] = JSON.parse(read(MIGRATION_KEYS_JSON));
    const sourcesWithNext = MIGRATION_SOURCES.filter((rel) => hasNextKey(read(rel), false));
    const problems = releaseViolations({ manifests, pins, keys, marker: readNextMarker(read(PLUGIN_TOOL)), sourcesWithNext });
    for (const problem of problems) process.stderr.write(`FAIL  release-check: ${problem}\n`);
    if (problems.length === 0) process.stdout.write('ok    release-check: the release is resolved\n');
    return problems.length === 0 ? 0 : 1;
  } catch (e) {
    process.stderr.write(`FAIL  release-check: ${message(e)}\n`);
    return 1;
  }
}

process.exitCode = main();
