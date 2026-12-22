import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, readJson } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

/** The top-level `on:` block's direct child keys, or `null` if absent. A whole-file substring
 *  search for `push:` would also match a step named "push", so this reads only the direct children of the top-level `on:` mapping. Handles both the block and inline forms. */
export function onTriggers(text: string): string[] | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((l) => /^on:/.test(l));
  if (startIdx === -1) return null;

  const inline = /^on:\s*(\S.*)$/.exec(lines[startIdx]);
  if (inline) {
    const value = inline[1].trim();
    const list = /^\[(.*)\]$/.exec(value);
    if (list) return list[1].split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    return [value];
  }

  const keys: string[] = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    if (/^\S/.test(line)) break; // back to top-level indentation — on: block ended
    const m = /^  ([A-Za-z0-9_-]+):/.exec(line);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/** `null` when every entry's `version` agrees (a single entry always agrees); otherwise one
 *  message naming each path with its version, a non-string counted as `missing`. */
export function versionFileDisagreement(entries: { path: string; version: unknown }[]): string | null {
  const versions = entries.map((e) => (typeof e.version === 'string' ? e.version : null));
  if (versions.every((v) => v === versions[0] && v !== null)) return null;
  return entries.map((e, i) => `'${e.path}' is '${versions[i] ?? 'missing'}'`).join(' but ');
}

/** `null` when the marketplace's single plugin entry pins `port-ai-app/port`'s `plugins/port` to `v<version>`; otherwise what is wrong. */
export function tagPinProblem(marketplace: any, version: unknown): string | null {
  const plugins = marketplace?.plugins;
  if (!Array.isArray(plugins) || plugins.length !== 1) return 'must have exactly one plugin entry';
  const source = plugins[0]?.source;
  if (source === null || typeof source !== 'object') return "the plugin entry's source must be a git-subdir object";
  if (source.source !== 'git-subdir' || source.url !== 'port-ai-app/port' || source.path !== 'plugins/port') {
    return `the plugin entry's source must be git-subdir port-ai-app/port plugins/port, got ${JSON.stringify(source)}`;
  }
  if (typeof version !== 'string' || source.ref !== `v${version}`) {
    return `the plugin entry's ref must be 'v${String(version)}', got ${JSON.stringify(source.ref)}`;
  }
  return null;
}

export default async function ({ expect, fail, note, ok }: Reporter) {
  // --- One authoritative result per check name and commit — the push trigger must never
  // come back to checks.yml, since its run would land on the open release pull request's own head SHA that pull_request already produced for. ---
  {
    // Self-test onTriggers first, in both directions.
    const syntheticBlock = ['on:', '  push:', '  pull_request:', 'permissions:', '  contents: read'].join('\n');
    const syntheticInline = 'on: push\npermissions:\n  contents: read';
    const syntheticNone = 'name: X\npermissions:\n  contents: read';
    expect(!(JSON.stringify(onTriggers(syntheticBlock)) !== JSON.stringify(['push', 'pull_request'])), 'checks-triggers', 'onTriggers self-test: block form must return its direct child keys in order');
    expect(!(JSON.stringify(onTriggers(syntheticInline)) !== JSON.stringify(['push'])), 'checks-triggers', 'onTriggers self-test: inline scalar form must return a one-element array');
    expect(!(onTriggers(syntheticNone) !== null), 'checks-triggers', 'onTriggers self-test: a file with no on: block must return null');

    const checksRel = '.github/workflows/checks.yml';
    const checksTriggers = onTriggers(readFileSync(join(root, checksRel), 'utf8'));
    expect(!(JSON.stringify(checksTriggers) !== JSON.stringify(['pull_request'])), 'checks-triggers', `${checksRel}: on: must be exactly ['pull_request'], got ${JSON.stringify(checksTriggers)} — a push trigger recreates the two-readers-of-the-same-commit race`);
  }

  // --- The root marketplace pins the plugin to its release tag, so a plain `marketplace add`
  // from the integration branch installs the latest release rather than the checkout. ---
  {
    const good = { plugins: [{ source: { source: 'git-subdir', url: 'port-ai-app/port', path: 'plugins/port', ref: 'v1.2.3' } }] };
    const bad = { plugins: [{ source: './plugins/port' }] };
    expect(tagPinProblem(good, '1.2.3') === null, 'release-tag-pin', 'tagPinProblem self-test: a pinned entry at the matching version must pass');
    expect(tagPinProblem(good, '1.2.4') !== null, 'release-tag-pin', 'tagPinProblem self-test: a ref behind the version must fail');
    expect(tagPinProblem(bad, '1.2.3') !== null, 'release-tag-pin', 'tagPinProblem self-test: a relative-path source must fail');

    const cfg = readJson('.claude/port.config.json');
    const manifestRel = (cfg.release?.versionFiles ?? [])[0] ?? 'plugins/port/.claude-plugin/plugin.json';
    const problem = tagPinProblem(readJson('.claude-plugin/marketplace.json'), readJson(manifestRel).version);
    if (problem) fail('release-tag-pin', `.claude-plugin/marketplace.json: ${problem} — fix: the release bump rewrites ref alongside ${manifestRel}`);
    else ok();
  }

  // --- release/SKILL.md pin: a prose edit must never quietly drop the marketplace-ref rewrite
  // or rename the "Release v<version>" title form the in-flight release parser depends on. ---
  {
    const rel = 'plugins/port/skills/release/SKILL.md';
    const text = readFileSync(join(root, rel), 'utf8');
    for (const phrase of ['set that `ref` to `v<version>`', 'Release v<version>', 'Release v<X.Y.Z>']) {
      expect(text.includes(phrase), 'release-skill-pin', `${rel} no longer says "${phrase}"`);
    }
  }

  // --- version-files-agree: every release.versionFiles manifest must carry the same version,
  // so the plugin and the desktop app never report two different numbers after a release. ---
  {
    const agreeCases: { name: string; entries: { path: string; version: unknown }[]; want: string | null }[] = [
      { name: 'agreeing pair', entries: [{ path: 'a', version: '0.4.1' }, { path: 'b', version: '0.4.1' }], want: null },
      { name: 'disagreeing pair', entries: [{ path: 'a', version: '0.4.1' }, { path: 'b', version: '0.4.0' }], want: "'a' is '0.4.1' but 'b' is '0.4.0'" },
      { name: 'single entry', entries: [{ path: 'a', version: '0.4.1' }], want: null },
      { name: 'missing version', entries: [{ path: 'a', version: undefined }], want: "'a' is 'missing'" },
    ];
    for (const c of agreeCases) {
      const got = versionFileDisagreement(c.entries);
      expect(!(got !== c.want), 'version-files-agree', `versionFileDisagreement self-test '${c.name}': expected ${JSON.stringify(c.want)}, got ${JSON.stringify(got)}`);
    }

    const releaseCfg = readJson('.claude/port.config.json');
    const agreeVersionFiles: string[] = releaseCfg.release?.versionFiles ?? [];
    if (releaseCfg.release?.versionSource !== 'package') {
      note('version-files-agree: release.versionSource is not package — nothing to compare');
      ok();
    } else if (agreeVersionFiles.length < 2) {
      note('version-files-agree: fewer than two release.versionFiles entries — nothing to compare');
      ok();
    } else {
      const entries = agreeVersionFiles.map((path) => ({ path, version: readJson(path).version }));
      const disagreement = versionFileDisagreement(entries);
      if (disagreement) {
        fail('version-files-agree', `${disagreement} — fix: set the lagging manifest to the version in '${agreeVersionFiles[0]}', or run /port:release for a release drift`);
      } else {
        ok();
      }
    }
  }

  note('release: one-check-per-commit trigger guard, release-tag-pin, SKILL.md pin, version-files-agree');
}
