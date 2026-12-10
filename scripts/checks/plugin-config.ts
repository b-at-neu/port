import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, readJson } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

// The plugin's config tool agrees with the app's version rules, its template, and the skills that gate on it.
export default async function ({ expect }: Reporter) {
  const toolRel = 'plugins/port/tools/config.mjs';
  const tool = await import(pathToFileURL(join(root, toolRel)).href);

  const cases: [string, string, string][] = [
    ['1.7', '1.7', 'ok'],
    ['1.6', '1.7', 'upgrade'],
    ['1.8', '1.7', 'newer'],
    ['0.0', '1.7', 'upgrade-required'],
    ['1.7', '2.0', 'upgrade-required'],
    ['2.0', '1.7', 'newer'],
  ];
  for (const [repo, plugin, want] of cases) {
    expect(tool.classify(repo, plugin) === want, 'plugin-config', `classify(${repo}, ${plugin}) should be ${want}, got ${tool.classify(repo, plugin)}`);
  }
  for (const bad of [{}, { portVersion: 7 }, { portVersion: '1.7.2' }, { portVersion: 'x' }, null]) {
    expect(tool.probePortVersion(bad) === '0.0', 'plugin-config', `probePortVersion(${JSON.stringify(bad)}) must read as 0.0`);
  }

  const upgradeSource = readFileSync(join(root, toolRel), 'utf8');
  const appSource = readFileSync(join(root, 'apps/desktop/src/main/repos/upgrade/retire-plugin-commands.ts'), 'utf8');
  const listOf = (text: string, pattern: RegExp) => pattern.exec(text)?.[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).join(',');
  const pluginKeys = listOf(upgradeSource, /RETIRED_COMMAND_KEYS = \[([^\]]*)\]/);
  const appKeys = listOf(appSource, /RETIRED_COMMAND_KEYS = \[([^\]]*)\]/);
  expect(pluginKeys !== undefined && pluginKeys === appKeys, 'plugin-config', `${toolRel}'s retired command keys (${pluginKeys}) must equal the app's (${appKeys})`);

  const version = readJson('plugins/port/.claude-plugin/plugin.json').version as string;
  const rendered = tool.render(tool.defaultAnswers(), version);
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
