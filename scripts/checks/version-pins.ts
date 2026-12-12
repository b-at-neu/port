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
  bumpRefusal,
  pinWriteTarget,
  withManifestVersion,
  withPortVersion,
} from '#lib/port-version.ts';
import type { Reporter } from '#lib/report.ts';

const BREAKING_2_0 = [{ version: '2.0', kind: 'breaking' }];
const ADDITIVE_2_0 = [{ version: '2.0', kind: 'additive' }];
const hasPin = (text: string): boolean => new RegExp(PIN.source).test(text);

export default async function ({ expect, fail, note, ok }: Reporter) {
  // Self-tests first: each rule must reach both verdicts.
  const refusals: [string, string, readonly { version: string; kind: string }[], boolean][] = [
    ['1.7', '2.0.0', BREAKING_2_0, false],
    ['1.7', '1.8.0', BREAKING_2_0, true],
    ['1.7', '1.7.1', BREAKING_2_0, true],
    ['2.0', '2.1.0', BREAKING_2_0, false],
    ['1.7', '1.8.0', ADDITIVE_2_0, false],
    ['1.7', '2.1.0', ADDITIVE_2_0, false],
    ['1.7', 'v2', BREAKING_2_0, true],
    ['1.7', '3.0.0', BREAKING_2_0, false],
    ['1.7', '2.0.1', BREAKING_2_0, true],
  ];
  for (const [current, next, keys, refused] of refusals) {
    expect(
      (bumpRefusal(current, next, keys) !== null) === refused,
      'version-pins',
      `self-test: bumpRefusal(${current}, ${next}) should ${refused ? 'refuse' : 'allow'}`,
    );
  }

  const json = '{\n  "portVersion": "1.7",\n  "tracker": "github"\n}\n';
  const yaml = '    "portVersion": "1.7",\n    other: "1.7"\n';
  expect(withPortVersion(json, '2.0') === '{\n  "portVersion": "2.0",\n  "tracker": "github"\n}\n', 'version-pins', 'self-test: withPortVersion did not rewrite a JSON pin and keep the other bytes');
  expect(withPortVersion(yaml, '2.0') === '    "portVersion": "2.0",\n    other: "1.7"\n', 'version-pins', 'self-test: withPortVersion did not rewrite an embedded pin and keep the other bytes');
  expect(withManifestVersion('{"name":"x"}', '2.0.0') === null, 'version-pins', 'self-test: withManifestVersion accepted a manifest with no version');
  expect(withManifestVersion('{"version":"1.0.0"}', '2.0.0') === '{\n  "version": "2.0.0"\n}\n', 'version-pins', 'self-test: withManifestVersion did not set the version');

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
