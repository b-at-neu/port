import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, readJson } from '#lib/files.ts';
import { MIGRATION_KEYS_JSON, keysMismatch } from '#lib/port-version.ts';
import type { Reporter } from '#lib/report.ts';

// The plugin's config tool agrees with the app's version rules, its template, and the skills that gate on it.
export default async function ({ expect }: Reporter) {
  const toolRel = 'plugins/port/tools/config.mjs';
  const tool = await import(pathToFileURL(join(root, toolRel)).href);

  const cases: [string, string, string][] = [
    ['2.0', '2.0', 'ok'],
    ['2.0', '2.1', 'upgrade'],
    ['2.1', '2.0', 'newer'],
    ['0.0', '2.0', 'upgrade-required'],
    ['2.0', '3.0', 'upgrade-required'],
    ['3.0', '2.0', 'newer'],
  ];
  for (const [repo, plugin, want] of cases) {
    expect(tool.classify(repo, plugin) === want, 'plugin-config', `classify(${repo}, ${plugin}) should be ${want}, got ${tool.classify(repo, plugin)}`);
  }
  const manifestVersion = readJson('plugins/port/.claude-plugin/plugin.json').version as string;
  const derived = tool.portVersionOf(manifestVersion) as string;
  const step = (version: string, kind: string) => ({ version, kind, apply: (state: { removed: string[] }) => ({ ...state, removed: [...state.removed, version] }) });
  const derivations: [string, { version: string; kind: string }[], string][] = [
    ['1.6.3', [], '1.6'],
    ['1.6.3', [step('next', 'additive')], '1.7'],
    ['1.6.3', [step('next', 'breaking')], '2.0'],
    ['2.0.0', [step('2.0', 'breaking')], '2.0'],
  ];
  for (const [semver, table, want] of derivations) {
    expect(tool.deriveVersion(semver, table) === want, 'plugin-config', `deriveVersion(${semver}, ${JSON.stringify(table)}) should be ${want}, got ${tool.deriveVersion(semver, table)}`);
  }
  const pinned = readJson('.claude/port.config.json').portVersion as string;
  expect(pinned === derived, 'plugin-config', `.claude/port.config.json pins portVersion ${pinned}, but the derived config version is ${derived}`);
  expect(tool.LEGACY_FLOOR === '2.0', 'plugin-config', `the plugin's LEGACY_FLOOR must be 2.0, got ${tool.LEGACY_FLOOR}`);
  for (const bad of [{}, { portVersion: 7 }, { portVersion: '1.7' }, { portVersion: '1.9' }, { portVersion: '2.0.2' }, { portVersion: 'x' }, null]) {
    expect(tool.probePortVersion(bad) === '0.0', 'plugin-config', `probePortVersion(${JSON.stringify(bad)}) must read as 0.0`);
  }
  for (const kept of ['2.0', '2.3']) {
    expect(tool.probePortVersion({ portVersion: kept }) === kept, 'plugin-config', `probePortVersion of ${kept} must keep it`);
  }
  const unstampedCheck = tool.checkLine({ repo: 'o/n' }, manifestVersion);
  expect(unstampedCheck.line === `UPGRADE-REQUIRED 0.0 ${derived}` && unstampedCheck.code === 4, 'plugin-config', `check on an unstamped config must print UPGRADE-REQUIRED 0.0 ${derived}, got ${unstampedCheck.line}`);
  const currentCheck = tool.checkLine({ repo: 'o/n', portVersion: derived }, manifestVersion);
  expect(currentCheck.line === `OK ${derived}` && currentCheck.code === 0, 'plugin-config', `check on a config at ${derived} must print OK ${derived}, got ${currentCheck.line}`);

  const mismatchCases: [string, { version: string; kind: string }[], boolean][] = [
    ['identical keys', [{ version: '2.0', kind: 'breaking' }], false],
    ['a changed version', [{ version: '2.1', kind: 'breaking' }], true],
    ['a changed kind', [{ version: '2.0', kind: 'additive' }], true],
    ['an extra entry', [{ version: '2.0', kind: 'breaking' }, { version: '2.1', kind: 'additive' }], true],
  ];
  for (const [name, plugin, mismatched] of mismatchCases) {
    expect((keysMismatch(plugin, [{ version: '2.0', kind: 'breaking' }]) !== null) === mismatched, 'plugin-config', `self-test: keysMismatch on ${name} should ${mismatched ? 'report' : 'accept'}`);
  }
  const pluginKeyList = (tool.MIGRATIONS as { version: string; kind: string }[]).map(({ version, kind }) => ({ version, kind }));
  const mismatch = keysMismatch(pluginKeyList, readJson(MIGRATION_KEYS_JSON));
  expect(mismatch === null, 'plugin-config', `${toolRel}'s MIGRATIONS must have the same (version, kind) keys as ${MIGRATION_KEYS_JSON}: ${String(mismatch)}`);

  const futureTable = [step('2.0', 'breaking'), step('3.0', 'breaking')];
  const futureRemoved = (config: object, semver: string, table: ReturnType<typeof step>[]) => tool.upgradeConfig(config, null, semver, table);
  const fromTwoOne = futureRemoved({ repo: 'o/n', portVersion: '2.1' }, '3.0.0', futureTable);
  expect(fromTwoOne.removed.join() === '3.0' && fromTwoOne.config.portVersion === '3.0', 'plugin-config', `a 2.1 config at 3.0 must run only the 3.0 entry, ran ${fromTwoOne.removed}`);
  const fromLegacy = futureRemoved({ repo: 'o/n' }, '3.0.0', futureTable);
  expect(fromLegacy.removed.join() === '2.0,3.0', 'plugin-config', `a 0.0 config at 3.0 must run both entries, ran ${fromLegacy.removed}`);

  const legacy = readJson('apps/desktop/tests/fixtures/port-config/0.0.json');
  const legacyUpgrade = tool.upgradeConfig(legacy, null, manifestVersion);
  const legacyCommands = Object.keys(legacyUpgrade.config.commands);
  expect(legacyUpgrade.config.portVersion === derived, 'plugin-config', `upgradeConfig of the 0.0 sample must stamp ${derived}, got ${legacyUpgrade.config.portVersion}`);
  expect(['worktrees', 'budget', 'tick', 'artifacts'].every((key) => !legacyCommands.includes(key)), 'plugin-config', `upgradeConfig of the 0.0 sample must drop every retired command, left ${legacyCommands}`);
  expect(legacyUpgrade.scripts.join() === 'scripts/port-worktrees.mjs,scripts/port-budget.mjs,scripts/port-artifacts.mjs', 'plugin-config', `upgradeConfig of the 0.0 sample must list the three scripts, got ${legacyUpgrade.scripts}`);

  const current = readJson('apps/desktop/tests/fixtures/port-config/2.0.json');
  const stampedUpgrade = tool.upgradeConfig({ ...current, portVersion: '1.7' }, null, manifestVersion);
  expect(JSON.stringify(stampedUpgrade.config) === JSON.stringify({ ...current, portVersion: derived }), 'plugin-config', 'upgradeConfig of a 1.7-stamped 2.0 sample must change only portVersion');
  expect(stampedUpgrade.removed.length === 0 && stampedUpgrade.scripts.length === 0, 'plugin-config', 'upgradeConfig of a 1.7-stamped 2.0 sample must remove and delete nothing');

  const versionOnly = tool.upgradeConfig({ ...current, portVersion: '2.0' }, null, '2.1.0', [step('2.0', 'breaking')]);
  expect(JSON.stringify(versionOnly.config) === JSON.stringify({ ...current, portVersion: '2.1' }) && versionOnly.removed.length === 0, 'plugin-config', 'a 2.0 config at 2.1 with no 2.1 entry must change only portVersion');

  const upgradeSource = readFileSync(join(root, toolRel), 'utf8');
  const appSource = readFileSync(join(root, 'apps/desktop/src/main/repos/upgrade/retire-plugin-commands.ts'), 'utf8');
  const listOf = (text: string, pattern: RegExp) => pattern.exec(text)?.[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).join(',');
  const pluginKeys = listOf(upgradeSource, /RETIRED_COMMAND_KEYS = \[([^\]]*)\]/);
  const appKeys = listOf(appSource, /RETIRED_COMMAND_KEYS = \[([^\]]*)\]/);
  expect(pluginKeys !== undefined && pluginKeys === appKeys, 'plugin-config', `${toolRel}'s retired command keys (${pluginKeys}) must equal the app's (${appKeys})`);

  const rendered = tool.render(tool.defaultAnswers(), manifestVersion);
  const template = readFileSync(join(root, 'plugins/port/templates/port.config.json'), 'utf8');
  expect(rendered.ok === true && rendered.content === template, 'plugin-config', `plugins/port/templates/port.config.json must equal ${toolRel}'s render of its default answers`);

  const skillsDir = join(root, 'plugins/port/skills');
  for (const name of readdirSync(skillsDir)) {
    if (name === 'plugin-cache-clean') continue;
    const text = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');
    const readsConfig = /port\.config\.json/.test(text);
    if (!readsConfig) continue;
    expect(text.includes('tools/config.mjs') || (name === 'pipeline' && readFileSync(join(skillsDir, name, 'PREFLIGHT.md'), 'utf8').includes('tools/config.mjs')), 'plugin-config', `skills/${name}/SKILL.md reads the config but never runs the version gate (tools/config.mjs)`);
  }
}
