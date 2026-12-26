// The plugin's sign-in tool: its pure decisions, then its store and lock against a local fake server.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { root } from '#lib/files.ts';
import { message } from '#lib/errors.ts';
import type { Reporter } from '#lib/report.ts';

const TOOL_REL = 'plugins/port/tools/github-token.mjs';
const CHECK = 'github-token';
const HOUR = 3_600_000;

const pair = (n: number) => ({ access_token: `access-${n}`, expires_in: 28_800, refresh_token: `refresh-${n}`, refresh_token_expires_in: 15_000_000 });

/** A stand-in for GitHub and the token service whose refresh tokens work once. */
async function fakeServer(refreshDelayMs: number) {
  const state = { generation: 1, refreshes: 0, mints: 0, rejected: '' };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const reply = (status: number, value: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.url === '/login/device/code') return reply(200, { device_code: 'device', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', interval: 1, expires_in: 900 });
    if (req.url === '/login/oauth/access_token') return reply(200, pair(state.generation));
    if (req.url === '/user') return reply(200, { id: 7, login: 'octo' });
    if (req.url === '/refresh') {
      await new Promise((resolve) => setTimeout(resolve, refreshDelayMs));
      if (body.refresh_token !== `refresh-${state.generation}`) return reply(401, { error: 'refresh failed' });
      state.generation++;
      state.refreshes++;
      return reply(200, pair(state.generation));
    }
    if (req.url === '/token') {
      if (req.headers.authorization === `Bearer ${state.rejected}`) return reply(401, { error: 'invalid user token' });
      state.mints++;
      return reply(200, { token: `installation-${state.mints}`, expires_at: new Date(Date.now() + HOUR).toISOString() });
    }
    return reply(404, {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  return { state, url, close: () => server.close() };
}

export default async function ({ expect, fail, note }: Reporter) {
  const toolUrl = pathToFileURL(join(root, TOOL_REL)).href;
  const tool = await import(toolUrl);
  const now = 1_000_000_000_000;

  // --- Pure decisions --------------------------------------------------------
  {
    const same = (name: string, got: unknown, want: unknown) =>
      expect(JSON.stringify(got) === JSON.stringify(want), CHECK, `${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

    same('parseRepo plain', tool.parseRepo('acme/widgets.js'), { owner: 'acme', name: 'widgets.js' });
    for (const bad of ['acme', 'acme/..', 'acme/.', '../widgets', 'acme/a/b', 'acme/a b', '', undefined]) same(`parseRepo ${String(bad)}`, tool.parseRepo(bad), null);

    same('hasTimeLeft outside the margin', tool.hasTimeLeft(now + 6 * 60_000, now), true);
    same('hasTimeLeft inside the margin', tool.hasTimeLeft(now + 4 * 60_000, now), false);
    same('hasTimeLeft of a non-number', tool.hasTimeLeft(undefined, now), false);

    const dead = () => false;
    const alive = () => true;
    same('lock: young and dead', tool.lockIsStale({ createdAt: now - 20_000, pid: 1 }, now, dead), false);
    same('lock: over 30s and dead', tool.lockIsStale({ createdAt: now - 31_000, pid: 1 }, now, dead), true);
    same('lock: over 30s and alive', tool.lockIsStale({ createdAt: now - 31_000, pid: 1 }, now, alive), false);
    same('lock: over 10min and alive', tool.lockIsStale({ createdAt: now - 11 * 60_000, pid: 1 }, now, alive), true);

    same('poll pending', tool.pollStep({ error: 'authorization_pending' }, 5, now), { kind: 'wait', interval: 5 });
    same('poll slow_down', tool.pollStep({ error: 'slow_down' }, 5, now), { kind: 'wait', interval: 10 });
    same('poll slow_down with interval', tool.pollStep({ error: 'slow_down', interval: 12 }, 5, now), { kind: 'wait', interval: 12 });
    same('poll denied', tool.pollStep({ error: 'access_denied' }, 5, now), { kind: 'denied' });
    same('poll expired', tool.pollStep({ error: 'expired_token' }, 5, now), { kind: 'expired' });
    same('poll success', tool.pollStep(pair(1), 5, now).kind, 'success');
    same('poll without a refresh token', tool.pollStep({ access_token: 'a' }, 5, now), { kind: 'failed' });

    same('refresh ok', tool.refreshReply(200, pair(2), now).kind, 'ok');
    same('refresh 401', tool.refreshReply(401, {}, now), { kind: 'expired' });
    for (const status of [0, 200, 400, 429, 500, 502]) same(`refresh ${status} keeps the session`, tool.refreshReply(status, null, now), { kind: 'unavailable' });

    same('token ok', tool.tokenReply(200, { token: 't', expires_at: new Date(now).toISOString() }), { kind: 'ok', token: 't', expiresAt: now });
    same('token 200 without expiry', tool.tokenReply(200, { token: 't' }), { kind: 'unavailable' });
    same('token 401', tool.tokenReply(401, null), { kind: 'unauthorized' });
    same('token not installed', tool.tokenReply(403, { error: 'not_installed', install_url: 'https://github.com/apps/x' }), { kind: 'not-installed', installUrl: 'https://github.com/apps/x' });
    same('token other 403', tool.tokenReply(403, { error: 'insufficient_access' }), { kind: 'no-access' });
    for (const status of [0, 400, 429, 500, 502]) same(`token ${status}`, tool.tokenReply(status, null), { kind: 'unavailable' });

    for (const bad of [undefined, '', '${CLAUDE_PLUGIN_DATA}', 'relative/dir']) {
      let refused = false;
      try {
        tool.resolveDataDir(bad, undefined);
      } catch {
        refused = true;
      }
      expect(refused, CHECK, `resolveDataDir(${String(bad)}) must be refused`);
    }
    same('an empty --data never falls back to the variable', (() => {
      try {
        return tool.resolveDataDir('', tmpdir());
      } catch {
        return 'refused';
      }
    })(), 'refused');
  }

  // A computed specifier keeps the scripts typecheck out of the desktop's build-time globals.
  const { TOKEN_SERVICE_URL } = await import(pathToFileURL(join(root, 'apps/desktop/src/utils/github-app.ts')).href);
  expect(tool.SERVICE_URL === TOKEN_SERVICE_URL, CHECK, `${TOOL_REL}'s service URL (${tool.SERVICE_URL}) must equal the desktop's TOKEN_SERVICE_URL (${TOKEN_SERVICE_URL})`);
  expect(!/client_secret|PRIVATE KEY/i.test(readFileSync(join(root, TOOL_REL), 'utf8')), CHECK, `${TOOL_REL} must hold no client secret or private key`);

  const base = mkdtempSync(join(tmpdir(), 'port-github-token-'));
  const server = await fakeServer(1000);
  try {
    const endpoints = { serviceUrl: server.url, githubUrl: server.url, apiUrl: server.url };
    const client = (dataDir: string, extra: object = {}) => tool.createClient({ dataDir, ...endpoints, sleep: async () => {}, ...extra });
    const posix = process.platform !== 'win32';
    if (!posix) note(`${CHECK}: the 0600 assertions are skipped on Windows, which has no POSIX file mode`);
    const ownerOnly = (file: string, when: string) => {
      if (posix) expect((statSync(file).mode & 0o777) === 0o600, CHECK, `${file} must be 0600 ${when}`);
    };
    const readAuth = (dir: string) => JSON.parse(readFileSync(join(dir, 'auth.json'), 'utf8'));
    const expireUserToken = (dir: string) => writeFileSync(join(dir, 'auth.json'), JSON.stringify({ ...readAuth(dir), accessExpiresAt: 0 }));

    // --- Sign-in, the token cache and sign-out --------------------------------
    const dir = join(base, 'data');
    await client(dir).signIn();
    expect((await client(dir).waitSignIn()).includes('@octo'), CHECK, 'sign-in --wait must report the login');
    expect(!existsSync(join(dir, 'pending.json')), CHECK, 'sign-in must delete pending.json');
    ownerOnly(join(dir, 'auth.json'), 'after sign-in');

    const first = await client(dir).token('Acme/Widgets');
    const second = await client(dir).token('acme/widgets');
    expect(first.token === second.token && server.state.mints === 1, CHECK, 'a second token call must come from the cache');
    ownerOnly(join(dir, 'tokens', 'acme+widgets.json'), 'after a mint');

    server.state.rejected = readAuth(dir).accessToken;
    await client(dir).token('acme/other');
    expect(server.state.refreshes === 1 && server.state.mints === 2, CHECK, 'a 401 from /token must refresh once and retry');

    // --- Two processes refresh at once ----------------------------------------
    expireUserToken(dir);
    const child = join(base, 'refresh.mjs');
    writeFileSync(
      child,
      `import { createClient } from ${JSON.stringify(toolUrl)};\n` +
        `const session = await createClient(${JSON.stringify({ dataDir: dir, ...endpoints })}).session();\n` +
        `process.stdout.write(session.accessToken);\n`,
    );
    const before = server.state.refreshes;
    const spawnChild = () => promisify(execFile)(process.execPath, [child], { timeout: 30_000 });
    const results = await Promise.allSettled([spawnChild(), spawnChild()]);
    const tokens = results.map((r) => (r.status === 'fulfilled' ? r.value.stdout : `failed: ${message(r.reason)}`));
    const newest = `access-${server.state.generation}`;
    expect(tokens.every((t) => t === newest), CHECK, `both concurrent sessions must get ${newest}, got ${tokens.join(' | ')}`);
    expect(server.state.refreshes === before + 1, CHECK, `concurrent sessions must refresh exactly once, refreshed ${server.state.refreshes - before} times`);
    if (existsSync(join(dir, 'auth.json'))) {
      expect(readAuth(dir).refreshToken === `refresh-${server.state.generation}`, CHECK, 'auth.json must hold the newest refresh token');
      ownerOnly(join(dir, 'auth.json'), 'after a refresh');
    } else fail(CHECK, 'auth.json was deleted by a concurrent refresh');

    await client(dir).signOut();
    expect(!existsSync(join(dir, 'auth.json')) && !existsSync(join(dir, 'tokens')), CHECK, 'sign-out must delete auth.json and tokens/');

    await client(dir).signIn();
    const signOutWhileWaiting = client(dir, { sleep: async () => { await client(dir).signOut(); } });
    const cancelled = await signOutWhileWaiting.waitSignIn().then(() => false, () => true);
    expect(cancelled && !existsSync(join(dir, 'auth.json')), CHECK, 'a sign-out during sign-in --wait must not be undone by the approval');

    // --- Stale and live locks --------------------------------------------------
    const lockDir = join(base, 'lock');
    const lockFile = join(lockDir, 'auth.lock');
    mkdirSync(lockDir);
    writeFileSync(lockFile, JSON.stringify({ pid: process.pid, createdAt: Date.now() - 11 * 60_000, nonce: 'old' }));
    let ran = false;
    await tool.withLock(lockDir, async () => { ran = true; }, 2000);
    expect(ran && !existsSync(lockFile), CHECK, 'a stale lock must be recovered and released');

    const live = JSON.stringify({ pid: process.pid, createdAt: Date.now(), nonce: 'live' });
    writeFileSync(lockFile, live);
    let refusal = '';
    try {
      await tool.withLock(lockDir, async () => {}, 300);
    } catch (e) {
      refusal = message(e);
    }
    expect(refusal.includes(lockFile) && readFileSync(lockFile, 'utf8') === live, CHECK, `a live lock must be kept and named, got '${refusal}'`);
  } catch (e) {
    fail(CHECK, `the fake-server scenario threw: ${message(e)}`);
  } finally {
    server.close();
    rmSync(base, { recursive: true, force: true });
  }
}
