#!/usr/bin/env node
// Usage: config.mjs write --answers <file> | check | upgrade — see docs/CONFIG-VERSION.md. Self-contained: no relative imports, Node 18+.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONFIG_PATH = '.claude/port.config.json';
const SETTINGS_PATH = '.claude/settings.json';
const SCHEMA_ID = 'https://raw.githubusercontent.com/port-ai-app/port/main/schema/port.config.schema.json';
const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const LINEAR_TEAM_KEY = /^[A-Z][A-Z0-9]{0,6}$/;
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const LEGACY = '0.0';
/** Configs below this read as legacy `0.0`; from here on every version is a real one. */
export const LEGACY_FLOOR = '2.0';
const RETIRED_COMMAND_KEYS = ['worktrees', 'budget', 'tracker', 'tick', 'forensics'];
const SETUP_COMMAND_KEYS = ['artifacts'];
const RETIRED_SCRIPTS = ['scripts/port-worktrees.mjs', 'scripts/port-budget.mjs', 'scripts/port-artifacts.mjs'];

const DEFAULT_ANSWERS = {
  tracker: 'github',
  repo: 'OWNER/NAME',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  bootstrap: [],
  checks: [],
  modules: { approvalGate: false, release: true, scope: true },
  labels: {},
  states: {},
};

export const defaultAnswers = () => structuredClone(DEFAULT_ANSWERS);

/** `semver`'s `major.minor`, or one step past it for an unreleased `next` entry in `table`: a major for a breaking one, a minor for an additive one. */
export function deriveVersion(semver, table) {
  const match = /^(\d+)\.(\d+)/.exec(semver);
  if (match === null) throw new Error(`plugin version '${semver}' has no leading major.minor`);
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const unreleased = table.filter((migration) => migration.version === 'next');
  if (unreleased.length === 0) return `${major}.${minor}`;
  return unreleased.some((migration) => migration.kind === 'breaking') ? `${major + 1}.0` : `${major}.${minor + 1}`;
}

/** The config version this plugin writes and understands, never stored: derived from its own version and its migration table. */
export const portVersionOf = (semver, table = MIGRATIONS) => deriveVersion(semver, table);

const parts = (version) => version.split('.').map(Number);

const compare = (a, b) => {
  const [aMajor, aMinor] = parts(a);
  const [bMajor, bMinor] = parts(b);
  return aMajor !== bMajor ? aMajor - bMajor : aMinor - bMinor;
};

/** Anything untrustworthy, or below the legacy floor, reads as legacy `0.0`, so a mangled version fails closed toward the upgrade. */
export function probePortVersion(config) {
  const value = config !== null && typeof config === 'object' ? config.portVersion : undefined;
  if (typeof value !== 'string' || !VERSION_PATTERN.test(value)) return LEGACY;
  return compare(value, LEGACY_FLOOR) < 0 ? LEGACY : value;
}

/** The entries a config at `from` still needs to reach `to`: an unreleased `next` entry while `from < to`, a released one when `from < key <= to`. */
export function pendingMigrations(table, from, to) {
  return table.filter((migration) => {
    if (migration.version === 'next') return compare(from, to) < 0;
    return compare(from, migration.version) < 0 && compare(migration.version, to) <= 0;
  });
}

/** Mirrors the app's `classifyCompatibility`: ok | newer | upgrade | upgrade-required. `plugin` is the derived config version. */
export function classify(repo, plugin) {
  const [repoMajor] = parts(repo);
  const [pluginMajor] = parts(plugin);
  const order = compare(repo, plugin);
  if (order > 0) return 'newer';
  if (repo === LEGACY || repoMajor < pluginMajor) return 'upgrade-required';
  return order < 0 ? 'upgrade' : 'ok';
}

const isStringList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry.length > 0);

/** Builds the config text for a set of answers, in the same key order as the app's `buildConfig`. */
export function render(answers, pluginVersion) {
  const a = { ...DEFAULT_ANSWERS, ...answers, modules: { ...DEFAULT_ANSWERS.modules, ...answers.modules } };
  const fail = (reason) => ({ ok: false, reason });
  if (a.tracker !== 'github' && a.tracker !== 'linear') return fail(`tracker must be 'github' or 'linear', got ${JSON.stringify(a.tracker)}`);
  if (typeof a.repo !== 'string' || !REPO_PATTERN.test(a.repo)) return fail(`repo must look like owner/name, got ${JSON.stringify(a.repo)}`);
  if (a.tracker === 'linear' && (typeof a.ticketPrefix !== 'string' || !LINEAR_TEAM_KEY.test(a.ticketPrefix))) {
    return fail(`ticketPrefix must be a Linear team key (1–7 uppercase letters or digits, starting with a letter) when tracker is linear, got ${JSON.stringify(a.ticketPrefix)}`);
  }
  if (typeof a.integration !== 'string' || a.integration.length === 0) return fail('integration must be a branch name');
  if (a.production !== null && (typeof a.production !== 'string' || a.production.length === 0)) return fail('production must be a branch name, or null for a single branch');
  if (a.production !== null && a.production === a.integration) {
    return fail(`branches.integration and branches.production are both '${a.integration}'. Pick a different release branch, or use one branch.`);
  }
  if (a.production === null && a.modules.release !== false) return fail('a single-branch repository must set modules.release to false');
  if (!isStringList(a.bootstrap)) return fail('bootstrap must be a list of commands');
  if (!Array.isArray(a.checks) || !a.checks.every((check) => check !== null && typeof check === 'object' && typeof check.run === 'string' && check.run.length > 0)) {
    return fail('checks must be a list of { run, fix } entries');
  }

  const config = {
    $schema: SCHEMA_ID,
    portVersion: portVersionOf(pluginVersion),
    tracker: a.tracker,
    repo: a.repo,
    ...(a.tracker === 'linear' ? { ticketPrefix: a.ticketPrefix } : {}),
    branches: { integration: a.integration, production: a.production },
    commands: {
      ...(a.bootstrap.length > 0 ? { bootstrap: a.bootstrap } : {}),
      ...(a.checks.length > 0 ? { checks: a.checks.map((check) => ({ run: check.run, fix: check.fix ?? null })) } : {}),
    },
    modules: { approvalGate: a.modules.approvalGate, release: a.modules.release, scope: a.modules.scope },
    ...(Object.keys(a.labels ?? {}).length > 0 ? { labels: a.labels } : {}),
    ...(Object.keys(a.states ?? {}).length > 0 ? { states: a.states } : {}),
  };
  return { ok: true, content: `${JSON.stringify(config, null, 2)}\n` };
}

const retiredRules = (command) => (typeof command === 'string' ? [`Bash(${command})`, `Bash(${command} *)`] : []);

/** The legacy migration over `{ config, settings, removed, scripts }`: removes retired keys and their permission rules, without stamping. A config with no valid `portVersion` also loses `commands.artifacts` and the copied scripts. */
function retireLegacy(state) {
  const { config, settings, removed } = state;
  const next = { ...config };
  const rules = [];
  const stamped = typeof config.portVersion === 'string' && VERSION_PATTERN.test(config.portVersion);
  const commandKeys = stamped ? RETIRED_COMMAND_KEYS : [...RETIRED_COMMAND_KEYS, ...SETUP_COMMAND_KEYS];
  if (!stamped) rules.push(...RETIRED_SCRIPTS.flatMap((path) => retiredRules(`node ${path}`)));

  if ('appOnly' in next) {
    delete next.appOnly;
    removed.push('appOnly');
  }
  if (next.release !== null && typeof next.release === 'object' && 'postPublishHook' in next.release) {
    const { postPublishHook, ...rest } = next.release;
    rules.push(...retiredRules(postPublishHook));
    if (Object.keys(rest).length > 0) next.release = rest;
    else delete next.release;
    removed.push('release.postPublishHook');
  }
  if (next.commands !== null && typeof next.commands === 'object') {
    const commands = { ...next.commands };
    for (const key of commandKeys) {
      if (!(key in commands)) continue;
      rules.push(...retiredRules(commands[key]));
      delete commands[key];
      removed.push(`commands.${key}`);
    }
    next.commands = commands;
  }
  if (Array.isArray(next.extraAllow) && rules.length > 0) {
    const kept = next.extraAllow.filter((rule) => !rules.includes(rule));
    if (kept.length !== next.extraAllow.length) removed.push('extraAllow rules for the removed commands');
    if (kept.length > 0) next.extraAllow = kept;
    else delete next.extraAllow;
  }

  let nextSettings = settings;
  const permissions = settings?.permissions;
  if (permissions !== null && typeof permissions === 'object') {
    const filtered = { ...permissions };
    let touched = false;
    for (const list of ['allow', 'deny']) {
      if (!Array.isArray(permissions[list])) continue;
      const kept = permissions[list].filter((rule) => !rules.includes(rule));
      if (kept.length !== permissions[list].length) {
        filtered[list] = kept;
        touched = true;
      }
    }
    if (touched) {
      nextSettings = { ...settings, permissions: filtered };
      removed.push(`${SETTINGS_PATH} permission rules for the removed commands`);
    }
  }

  return { config: next, settings: nextSettings, removed: [...removed], scripts: stamped ? [] : RETIRED_SCRIPTS };
}

/** The plugin's migrations, oldest first, keyed like the app's table; `next` until the release bump re-keys it. */
export const MIGRATIONS = [
  { version: '2.0', kind: 'breaking', apply: retireLegacy },
];

/** Folds the migrations pending for `config` over it, then stamps the version this plugin expects. `settings` is the parsed `.claude/settings.json`, or null. */
export function upgradeConfig(config, settings, pluginVersion, table = MIGRATIONS) {
  const from = probePortVersion(config);
  const to = deriveVersion(pluginVersion, table);
  const state = pendingMigrations(table, from, to).reduce((current, migration) => migration.apply(current), { config: { ...config }, settings, removed: [], scripts: [] });
  const rest = { ...state.config };
  delete rest.$schema;
  delete rest.portVersion;
  return { ...state, config: { ...(state.config.$schema === undefined ? {} : { $schema: state.config.$schema }), portVersion: to, ...rest } };
}

function pluginVersion() {
  const manifest = fileURLToPath(new URL('../.claude-plugin/plugin.json', import.meta.url));
  return JSON.parse(readFileSync(manifest, 'utf8')).version;
}

const out = (line, code) => {
  console.log(line);
  process.exitCode = code;
};

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readConfig() {
  if (!existsSync(CONFIG_PATH)) return { error: `no ${CONFIG_PATH} in this directory` };
  try {
    return { config: readJson(CONFIG_PATH) };
  } catch (error) {
    return { error: `${CONFIG_PATH} is not valid JSON: ${error.message}` };
  }
}

const VERDICTS = { ok: ['OK', 0], newer: ['NEWER', 2], upgrade: ['UPGRADE', 3], 'upgrade-required': ['UPGRADE-REQUIRED', 4] };

function runWrite(args) {
  const flag = args.indexOf('--answers');
  if (flag === -1 || args[flag + 1] === undefined) return out('FAIL usage: config.mjs write --answers <file>', 1);
  let answers;
  try {
    answers = readJson(args[flag + 1]);
  } catch (error) {
    return out(`FAIL cannot read answers: ${error.message}`, 1);
  }
  const built = render(answers, pluginVersion());
  if (!built.ok) return out(`FAIL ${built.reason}`, 1);
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, built.content);
  return out(`WROTE ${CONFIG_PATH}`, 0);
}

/** The verdict line and exit code `check` prints for a parsed config against a plugin semver. */
export function checkLine(config, pluginSemver) {
  const repo = probePortVersion(config);
  const plugin = portVersionOf(pluginSemver);
  const verdict = classify(repo, plugin);
  const [word, code] = VERDICTS[verdict];
  return { line: verdict === 'ok' ? `${word} ${plugin}` : `${word} ${repo} ${plugin}`, code };
}

function runCheck() {
  const read = readConfig();
  if (read.error !== undefined) return out(`FAIL ${read.error}`, 1);
  const { line, code } = checkLine(read.config, pluginVersion());
  return out(line, code);
}

function runUpgrade() {
  const read = readConfig();
  if (read.error !== undefined) return out(`FAIL ${read.error}`, 1);
  const plugin = portVersionOf(pluginVersion());
  const repo = probePortVersion(read.config);
  if (classify(repo, plugin) === 'newer') return out(`NEWER ${repo} ${plugin}`, 2);

  let settings = null;
  if (existsSync(SETTINGS_PATH)) {
    try {
      settings = readJson(SETTINGS_PATH);
    } catch (error) {
      return out(`FAIL ${SETTINGS_PATH} is not valid JSON: ${error.message}`, 1);
    }
  }
  const upgraded = upgradeConfig(read.config, settings, pluginVersion());
  writeFileSync(CONFIG_PATH, `${JSON.stringify(upgraded.config, null, 2)}\n`);
  if (upgraded.settings !== settings) writeFileSync(SETTINGS_PATH, `${JSON.stringify(upgraded.settings, null, 2)}\n`);
  for (const what of upgraded.removed) console.log(`REMOVED ${what}`);
  for (const path of upgraded.scripts) {
    if (!existsSync(path)) continue;
    rmSync(path);
    console.log(`DELETED ${path}`);
  }
  return out(`UPGRADED ${repo} ${plugin}`, 0);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'write') runWrite(args);
  else if (command === 'check') runCheck();
  else if (command === 'upgrade') runUpgrade();
  else out('FAIL usage: config.mjs write --answers <file> | check | upgrade', 1);
}
