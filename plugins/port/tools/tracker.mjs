#!/usr/bin/env node
// Vendor-neutral ticket creation for /port:scope, self-contained. Verbs take ticket keys, never
// vendor identifiers; the backend is chosen from `tracker` in .claude/port.config.json.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `usage:
  tracker.mjs create --title "<title>" --body-file <path>
  tracker.mjs link-child --parent <key> --child <key>
  tracker.mjs block --blocked <key> --by <key>`;

const BLOCK_MUTATION =
  'mutation($issueId: ID!, $blockingIssueId: ID!) { addBlockedBy(input: { issueId: $issueId, blockingIssueId: $blockingIssueId }) { clientMutationId } }';

class TrackerError extends Error {}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Accepts a ticket key under the prefix or a bare number; returns the number, or null for anything else. */
export function parseKey(text, prefix = '#') {
  const head = prefix === '#' ? '#' : `${escapeRegex(prefix)}-`;
  const m = new RegExp(`^(?:${head})?([1-9]\\d*)$`, prefix === '#' ? '' : 'i').exec(String(text ?? '').trim());
  return m ? Number(m[1]) : null;
}

/** A hash and the number for the `#` prefix, otherwise the prefix, a dash and the number. */
export function renderKey(prefix, n) {
  return prefix === '#' ? `#${n}` : `${prefix}-${n}`;
}

/** Reads the issue number off the last non-blank line `gh issue create` printed. */
export function issueNumberFromUrl(stdout) {
  const lines = String(stdout ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const m = /\/issues\/(\d+)$/.exec(lines.at(-1) ?? '');
  return m ? Number(m[1]) : null;
}

/** The failure in a GraphQL envelope, or null when the call succeeded. Read stdout whatever gh's exit status. */
export function graphqlFailure(stdout) {
  let body;
  try {
    body = JSON.parse(stdout);
  } catch {
    return 'unparsable response';
  }
  const first = body?.errors?.[0]?.message;
  if (first) return first;
  if (!body?.data?.addBlockedBy) return 'no data';
  return null;
}

function defaultRun(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  if (r.error) return { status: null, stdout: '', stderr: r.error.code === 'ENOENT' ? 'ENOENT' : String(r.error.message) };
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function createGithubBackend({ repo, run }) {
  const gh = (verb, args) => {
    const r = run('gh', args);
    if (r.stderr === 'ENOENT' && r.status === null) throw new TrackerError('`gh` is not on PATH');
    return { ...r, verb };
  };
  const ghOk = (verb, args) => {
    const r = gh(verb, args);
    if (r.status !== 0) {
      const line = (r.stderr || r.stdout).split('\n').find((l) => l.trim()) ?? `exit ${r.status}`;
      throw new TrackerError(`gh ${verb} — ${line.trim()}`);
    }
    return r;
  };
  const issueField = (number, field) => {
    const r = ghOk('api', ['api', `repos/${repo}/issues/${number}`]);
    let value;
    try {
      value = JSON.parse(r.stdout)[field];
    } catch {
      value = undefined;
    }
    if (value === undefined || value === null) throw new TrackerError(`gh api — issue #${number} has no ${field}`);
    return String(value);
  };

  return {
    createIssue({ title, bodyFile }) {
      const r = ghOk('issue create', ['issue', 'create', '--repo', repo, '--title', title, '--body-file', bodyFile]);
      const number = issueNumberFromUrl(r.stdout);
      if (number === null) {
        const line = r.stdout.split('\n').filter((l) => l.trim()).at(-1) ?? '';
        throw new TrackerError(
          `created an issue but could not read its number from gh's output — check ${repo} before re-running, or you'll get a duplicate: ${line}`,
        );
      }
      return { key: `#${number}`, url: r.stdout.trim().split('\n').filter(Boolean).at(-1) };
    },
    linkChild({ parent, child }) {
      const id = issueField(child, 'id');
      ghOk('api', ['api', `repos/${repo}/issues/${parent}/sub_issues`, '-X', 'POST', '-F', `sub_issue_id=${id}`]);
    },
    addBlockedBy({ blocked, by }) {
      const issueId = issueField(blocked, 'node_id');
      const blockingIssueId = issueField(by, 'node_id');
      const r = gh('api graphql', ['api', 'graphql', '-f', `query=${BLOCK_MUTATION}`, '-f', `issueId=${issueId}`, '-f', `blockingIssueId=${blockingIssueId}`]);
      const failure = graphqlFailure(r.stdout);
      if (failure) throw new TrackerError(`gh api graphql — ${failure}`);
    },
  };
}

const LINEAR_URL = 'https://api.linear.app/graphql';

/** Replaces every occurrence of the key in a message. */
export function redact(message, secret) {
  return secret ? String(message).split(secret).join('[redacted]') : String(message);
}

const TEAM_QUERY = 'query($key: String!) { teams(filter: { key: { eq: $key } }, first: 2) { nodes { id key } } }';
const ISSUE_QUERY = 'query($id: String!) { issue(id: $id) { id } }';
const CREATE_MUTATION =
  'mutation($teamId: String!, $title: String!, $description: String!) { issueCreate(input: { teamId: $teamId, title: $title, description: $description }) { success issue { identifier url } } }';
const PARENT_MUTATION = 'mutation($id: String!, $parentId: String!) { issueUpdate(id: $id, input: { parentId: $parentId }) { success } }';
const RELATION_MUTATION =
  'mutation($issueId: String!, $relatedIssueId: String!) { issueRelationCreate(input: { issueId: $issueId, relatedIssueId: $relatedIssueId, type: blocks }) { success } }';

export function createLinearBackend({ prefix, env, fetch }) {
  let apiKey;
  const secret = () => {
    apiKey ??= String(env.LINEAR_API_KEY ?? '').trim();
    if (!apiKey) {
      throw new TrackerError('LINEAR_API_KEY is not set — add a Linear API key in port, or export LINEAR_API_KEY before running this');
    }
    return apiKey;
  };
  const fail = (message) => new TrackerError(redact(message, apiKey));
  const uncertain = ` — check team ${prefix} before re-running, or you'll get a duplicate`;

  async function call(document, variables) {
    const key = secret();
    let res;
    try {
      res = await fetch(LINEAR_URL, {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/json', 'User-Agent': 'port-tracker' },
        body: JSON.stringify({ query: document, variables }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      throw Object.assign(fail(timedOut ? 'linear — did not answer in time' : `linear — unreachable: ${e?.message ?? e}`), { uncertain: true });
    }
    let text = '';
    let body = null;
    try {
      text = await res.text();
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const first = body?.errors?.[0];
    const code = first?.extensions?.code;
    if (res.status === 401 || code === 'AUTHENTICATION_ERROR') throw fail("linear — the API key was rejected; check it hasn't been revoked");
    if (res.status === 429 || code === 'RATELIMITED') throw fail('linear — rate limit used up; try again later');
    if (res.status === 403 || code === 'FORBIDDEN') {
      throw fail(`linear — the API key isn't allowed to do this: ${first?.extensions?.userPresentableMessage ?? first?.message ?? 'forbidden'}`);
    }
    if (res.status >= 500) throw Object.assign(fail(`linear — unreachable: HTTP ${res.status}`), { uncertain: true });
    if (body === null || typeof body !== 'object') throw Object.assign(fail("linear — reply wasn't in the expected shape"), { uncertain: true });
    if (Array.isArray(body.errors) && body.errors.length > 0) throw fail(`linear — ${first?.extensions?.userPresentableMessage ?? first?.message ?? 'request failed'}`);
    if (!body.data || typeof body.data !== 'object') throw Object.assign(fail("linear — reply wasn't in the expected shape"), { uncertain: true });
    return body.data;
  }

  const idOf = async (n) => {
    const data = await call(ISSUE_QUERY, { id: renderKey(prefix, n) });
    if (!data.issue?.id) throw fail(`linear — no issue ${renderKey(prefix, n)}`);
    return data.issue.id;
  };
  const succeeded = (payload, mutation) => {
    if (payload?.success !== true) throw fail(`linear — ${mutation} returned success: false`);
  };

  return {
    async createIssue({ title, bodyFile }) {
      let description;
      try {
        description = readFileSync(bodyFile, 'utf8');
      } catch (e) {
        throw new TrackerError(`could not read --body-file '${bodyFile}': ${e.message}`);
      }
      const teams = await call(TEAM_QUERY, { key: prefix });
      const team = teams.teams?.nodes?.[0];
      if (!team?.id) throw fail(`linear — no team with key ${prefix} is visible to this API key`);
      try {
        const data = await call(CREATE_MUTATION, { teamId: team.id, title, description });
        succeeded(data.issueCreate, 'issueCreate');
        const { identifier, url } = data.issueCreate.issue ?? {};
        if (!identifier) throw Object.assign(fail("linear — reply wasn't in the expected shape"), { uncertain: true });
        return { key: identifier, url };
      } catch (e) {
        if (e?.uncertain) throw new TrackerError(`${e.message}${uncertain}`);
        throw e;
      }
    },
    async linkChild({ parent, child }) {
      const childId = await idOf(child);
      const parentId = await idOf(parent);
      succeeded((await call(PARENT_MUTATION, { id: childId, parentId })).issueUpdate, 'issueUpdate');
    },
    async addBlockedBy({ blocked, by }) {
      const blockedId = await idOf(blocked);
      const byId = await idOf(by);
      succeeded((await call(RELATION_MUTATION, { issueId: byId, relatedIssueId: blockedId })).issueRelationCreate, 'issueRelationCreate');
    },
  };
}

export const BACKENDS = { github: createGithubBackend, linear: createLinearBackend };

/** The backend for `cfg.tracker` (default github), or `{ error }` for a vendor with none. */
export function backendFor(cfg, io) {
  const vendor = cfg.tracker ?? 'github';
  const factory = BACKENDS[vendor];
  if (!factory) return { error: `tracker '${vendor}' has no backend in this script — supported: ${Object.keys(BACKENDS).join(', ')}` };
  return { backend: factory({ repo: cfg.repo, prefix: cfg.ticketPrefix ?? '#', ...io }) };
}

function findRoot(startDir) {
  let dir = startDir;
  for (;;) {
    if (existsSync(join(dir, '.claude/port.config.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function flags(argv, names) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i]?.replace(/^--/, '');
    if (!argv[i]?.startsWith('--') || !names.includes(name) || argv[i + 1] === undefined) throw new TrackerError(`bad argument '${argv[i] ?? ''}'\n${USAGE}`);
    out[name] = argv[i + 1];
  }
  for (const n of names) if (out[n] === undefined) throw new TrackerError(`missing --${n}\n${USAGE}`);
  return out;
}

function key(text, flag, prefix) {
  const n = parseKey(text, prefix);
  if (n === null) throw new TrackerError(`--${flag} '${text}' is not a ticket key — expected ${renderKey(prefix, 123)}`);
  return n;
}

export async function execute(argv, cfg, io) {
  const [verb, ...rest] = argv;
  if (!['create', 'link-child', 'block'].includes(verb ?? '')) throw new TrackerError(USAGE);
  const names = { create: ['title', 'body-file'], 'link-child': ['parent', 'child'], block: ['blocked', 'by'] }[verb];
  const f = flags(rest, names);
  const prefix = cfg.ticketPrefix ?? '#';
  const keys = verb === 'create' ? {} : { a: key(f[names[0]], names[0], prefix), b: key(f[names[1]], names[1], prefix) };
  if (!cfg.repo) throw new TrackerError('.claude/port.config.json has no `repo`');
  const { backend, error } = backendFor(cfg, io);
  if (error) throw new TrackerError(error);
  if (verb === 'create') {
    const made = await backend.createIssue({ title: f.title, bodyFile: f['body-file'] });
    return `ok    created ${made.key} ${made.url}`;
  }
  if (verb === 'link-child') {
    await backend.linkChild({ parent: keys.a, child: keys.b });
    return `ok    linked ${renderKey(prefix, keys.b)} under ${renderKey(prefix, keys.a)}`;
  }
  await backend.addBlockedBy({ blocked: keys.a, by: keys.b });
  return `ok    ${renderKey(prefix, keys.a)} blocked by ${renderKey(prefix, keys.b)}`;
}

async function main() {
  const argv = process.argv.slice(2);
  try {
    if (argv.length === 0) {
      process.stdout.write(`${USAGE}\n`);
      process.exit(0);
    }
    const root = findRoot(process.cwd());
    if (!root) throw new TrackerError('.claude/port.config.json was not found in this or any parent directory — this repository is not port-managed.');
    const cfg = JSON.parse(readFileSync(join(root, '.claude/port.config.json'), 'utf8'));
    process.stdout.write(`${await execute(argv, cfg, { run: defaultRun, fetch: globalThis.fetch, env: process.env })}\n`);
  } catch (e) {
    if (!(e instanceof TrackerError)) throw e;
    process.stdout.write(`FAIL  ${e.message}\n`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
