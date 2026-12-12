// Every file that pins a portVersion is one `scripts/bump-version.ts` writes, or a frozen sample.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from '#lib/files.ts';
import { message } from '#lib/errors.ts';
import {
  FROZEN_PIN_PREFIXES,
  PIN,
  PIN_FILES,
  MIGRATION_KEYS_JSON,
  PLUGIN_TOOL,
  bumpRefusal,
  nextMarkerOf,
  pinWriteTarget,
  readNextMarker,
  releaseViolations,
  withManifestVersion,
  withNextMarkerCleared,
  withNextResolved,
  withPortVersion,
} from '#lib/port-version.ts';
import type { Reporter } from '#lib/report.ts';

const BREAKING_NEXT = [{ version: 'next', kind: 'breaking' }];
const ADDITIVE_NEXT = [{ version: 'next', kind: 'additive' }];
const RESOLVED = [{ version: '2.0', kind: 'breaking' }];
const hasPin = (text: string): boolean => new RegExp(PIN.source).test(text);

export default async function ({ expect, fail, note, ok }: Reporter) {
  // Self-tests first: each rule must reach both verdicts.
  const refusals: [string, string, readonly { version: string; kind: string }[], boolean][] = [
    ['1.6.3', '2.0.0', BREAKING_NEXT, false],
    ['1.6.3', '1.7.0', BREAKING_NEXT, true],
    ['1.6.3', '1.6.4', BREAKING_NEXT, true],
    ['1.6.3', '2.1.0', BREAKING_NEXT, true],
    ['1.6.3', '3.0.0', BREAKING_NEXT, false],
    ['2.0.0', '2.0.0', BREAKING_NEXT, true],
    ['1.6.3', '1.7.0', ADDITIVE_NEXT, false],
    ['1.6.3', '1.6.4', ADDITIVE_NEXT, true],
    ['1.6.3', '2.0.0', ADDITIVE_NEXT, false],
    ['1.6.3', '1.6.4', RESOLVED, false],
    ['1.6.3', '1.6.4', [], false],
    ['1.6.3', 'v2', BREAKING_NEXT, true],
  ];
  for (const [current, next, keys, refused] of refusals) {
    expect(
      (bumpRefusal(current, next, keys) !== null) === refused,
      'version-pins',
      `self-test: bumpRefusal(${current}, ${next}, ${JSON.stringify(keys)}) should ${refused ? 'refuse' : 'allow'}`,
    );
  }
  expect(nextMarkerOf(BREAKING_NEXT) === 'breaking' && nextMarkerOf(ADDITIVE_NEXT) === 'additive' && nextMarkerOf(RESOLVED) === null, 'version-pins', 'self-test: nextMarkerOf did not map next entries to the marker');
  expect(readNextMarker("export const NEXT = 'breaking';\n") === 'breaking' && readNextMarker('export const NEXT = null;\n') === null && readNextMarker('const x = 1;\n') === undefined, 'version-pins', 'self-test: readNextMarker misread the marker line');
  expect(withNextMarkerCleared("a\nexport const NEXT = 'additive';\nb\n") === 'a\nexport const NEXT = null;\nb\n' && withNextMarkerCleared('x') === null, 'version-pins', 'self-test: withNextMarkerCleared did not clear the marker line');
  expect(withNextResolved('[{ "version": "next", "kind": "breaking" }]', '2.0', true) === '[{ "version": "2.0", "kind": "breaking" }]', 'version-pins', 'self-test: withNextResolved did not re-key a JSON entry');
  expect(withNextResolved("  version: 'next',\n", '2.0', false) === "  version: '2.0',\n", 'version-pins', 'self-test: withNextResolved did not re-key a source entry');

  const resolved = { manifests: [['a.json', '2.0.0'], ['b.json', '2.0.0']] as const, pins: [['c.json', '2.0']] as const, keys: RESOLVED, marker: null, sourcesWithNext: [] };
  const releaseCases: [string, Parameters<typeof releaseViolations>[0], boolean][] = [
    ['a resolved release', resolved, true],
    ['a leftover next key', { ...resolved, keys: BREAKING_NEXT }, false],
    ['a leftover next in a source', { ...resolved, sourcesWithNext: ['x.ts'] }, false],
    ['a non-null marker', { ...resolved, marker: 'breaking' }, false],
    ['an unreadable marker', { ...resolved, marker: undefined }, false],
    ['a stale pin', { ...resolved, pins: [['c.json', '1.6']] }, false],
    ['a pre-release suffix', { ...resolved, manifests: [['a.json', '2.0.0-dev'], ['b.json', '2.0.0-dev']] }, false],
    ['disagreeing manifests', { ...resolved, manifests: [['a.json', '2.0.0'], ['b.json', '2.0.1']] }, false],
    ['a key above the app', { ...resolved, keys: [{ version: '3.0', kind: 'breaking' }] }, false],
    ['a breaking key on a minor', { ...resolved, manifests: [['a.json', '1.7.0'], ['b.json', '1.7.0']], pins: [['c.json', '1.7']], keys: [{ version: '1.7', kind: 'breaking' }] }, false],
    ['keys out of order', { ...resolved, manifests: [['a.json', '2.1.0'], ['b.json', '2.1.0']], pins: [['c.json', '2.1']], keys: [{ version: '2.0', kind: 'breaking' }, { version: '1.4', kind: 'additive' }] }, false],
  ];
  for (const [name, facts, clean] of releaseCases) {
    expect((releaseViolations(facts).length === 0) === clean, 'version-pins', `self-test: releaseViolations on ${name} should ${clean ? 'pass' : 'fail'}`);
  }

  const json = '{\n  "portVersion": "1.7",\n  "tracker": "github"\n}\n';
  const yaml = '    "portVersion": "1.7",\n    other: "1.7"\n';
  expect(withPortVersion(json, '2.0') === '{\n  "portVersion": "2.0",\n  "tracker": "github"\n}\n', 'version-pins', 'self-test: withPortVersion did not rewrite a JSON pin and keep the other bytes');
  expect(withPortVersion(yaml, '2.0') === '    "portVersion": "2.0",\n    other: "1.7"\n', 'version-pins', 'self-test: withPortVersion did not rewrite an embedded pin and keep the other bytes');
  expect(withManifestVersion('{"name":"x"}', '2.0.0') === null, 'version-pins', 'self-test: withManifestVersion accepted a manifest with no version');
  expect(withManifestVersion('{"version":"1.0.0"}', '2.0.0') === '{\n  "version": "2.0.0"\n}\n', 'version-pins', 'self-test: withManifestVersion did not set the version');

  // On every branch: the plugin's NEXT marker agrees with the app's `next` entries.
  try {
    const keys = JSON.parse(readFileSync(join(root, MIGRATION_KEYS_JSON), 'utf8'));
    const marker = readNextMarker(readFileSync(join(root, PLUGIN_TOOL), 'utf8'));
    expect(marker === nextMarkerOf(keys), 'version-pins', `${PLUGIN_TOOL} NEXT is ${String(marker)}, but the app's next entries in ${MIGRATION_KEYS_JSON} imply ${String(nextMarkerOf(keys))}`);
  } catch (e) {
    fail('version-pins', `couldn't compare the plugin's NEXT marker with the app's next entries: ${message(e)}`);
  }

  try {
    const config = JSON.parse(readFileSync(join(root, '.claude/port.config.json'), 'utf8'));
    expect(config?.release?.versionCommand === 'node scripts/bump-version.ts {{version}}', 'version-pins', "release.versionCommand in .claude/port.config.json must be 'node scripts/bump-version.ts {{version}}', or the release bump skips the migration and NEXT-marker resolution");
  } catch (e) {
    fail('version-pins', `couldn't read release.versionCommand from .claude/port.config.json: ${message(e)}`);
  }

  let tracked: string[];
  try {
    tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch (e) {
    note(`version-pins: 'git ls-files' unavailable (${message(e)}) — skipping the repository scan`);
    return;
  }

  let scanned = 0;
  for (const rel of tracked) {
    let text: string;
    try {
      const buf = readFileSync(join(root, rel));
      if (buf.subarray(0, 8192).includes(0)) continue;
      text = buf.toString('utf8');
    } catch {
      continue;
    }
    scanned++;
    if (!hasPin(text) || pinWriteTarget(rel) || FROZEN_PIN_PREFIXES.some((p) => rel.startsWith(p))) continue;
    fail(
      'version-pins',
      `${rel} pins portVersion but scripts/bump-version.ts never writes it — add it to PIN_FILES, or to FROZEN_PIN_PREFIXES when the value is a frozen sample`,
    );
  }

  for (const rel of PIN_FILES) {
    let text = '';
    try {
      text = readFileSync(join(root, rel), 'utf8');
    } catch {
      // reported below as not pinning
    }
    expect(hasPin(text), 'version-pins', `PIN_FILES lists ${rel}, which is absent or pins no portVersion — remove the stale entry`);
  }
  ok();
  note(`version-pins: scanned ${scanned} tracked files for portVersion pins`);
}
