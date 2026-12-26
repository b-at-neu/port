#!/usr/bin/env node
// Signs the operator in to port's GitHub App and hands out one-repository installation tokens.
import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const CLIENT_ID = 'Iv23lixmKRSzbGLSAdJF';
// No environment override, so nothing can redirect a user token.
export const SERVICE_URL = 'https://port-token-service.vercel.app';
export const EXIT = { ok: 0, usage: 1, pending: 3, signedOut: 4, notInstalled: 5, noAccess: 6, unavailable: 7 };

const REQUEST_TIMEOUT_MS = 15_000;
const EXPIRY_MARGIN_MS = 5 * 60_000;
const LOCK_WAIT_MS = 45_000;
const STALE_DEAD_MS = 30_000;
const STALE_ALWAYS_MS = 10 * 60_000;
// How long one `sign-in --wait` call polls. Finishing an approval takes longer, so the skill raises Bash's timeout.
const SIGN_IN_WAIT_MS = 85_000;
const STORE_VERSION = 1;
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];

const SIGNED_OUT = 'Not signed in to GitHub. Run `/port:sign-in`.';
const SESSION_EXPIRED = 'Your GitHub sign-in expired. Run `/port:sign-in`.';
const SERVICE_DOWN = "port's token service isn't responding. You're still signed in, so try again shortly.";
const GITHUB_DOWN = "GitHub isn't responding. Try again shortly.";
// The session is kept, so `status` still reports it: signing out is the only way to replace it.
const SIGN_IN_REFUSED = "port's token service refused your sign-in. Sign out with `/port:sign-in`, then sign in again.";
const SIGN_IN_CANCELLED = 'This sign-in was cancelled by a sign-out or a newer sign-in. Run `/port:sign-in`.';

export class Failure extends Error {
  constructor(code, text) {
    super(text);
    this.code = code;
  }
}

const object = (value) => (typeof value === 'object' && value !== null ? value : {});
const text = (value) => typeof value === 'string' && value !== '';
const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const signedInLine = (login) => `Signed in to GitHub as @${login}. This covers every repository on this machine.`;

/** `{ owner, name }`, or null for anything that is not a plain `owner/name`. */
export function parseRepo(raw) {
  const m = /^([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+)$/.exec(typeof raw === 'string' ? raw : '');
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return { owner: m[1], name: m[2] };
}

export function resolveDataDir(flag, env) {
  const value = flag ?? env;
  if (!text(value) || value.includes('${') || !isAbsolute(value)) {
    throw new Failure(EXIT.usage, 'No data folder. Pass --data <dir>, or set CLAUDE_PLUGIN_DATA to an absolute path.');
  }
  return value;
}

export function hasTimeLeft(expiresAt, now, margin = EXPIRY_MARGIN_MS) {
  return Number.isFinite(expiresAt) && expiresAt - now > margin;
}

export function lockIsStale({ createdAt, pid }, now, isAlive) {
  const age = now - createdAt;
  if (age > STALE_ALWAYS_MS) return true;
  return age > STALE_DEAD_MS && !(Number.isInteger(pid) && isAlive(pid));
}

/** The token pair in a GitHub or `/refresh` reply, or null when any part is missing. */
function tokenPair(body, now) {
  const b = object(body);
  if (!text(b.access_token) || !text(b.refresh_token) || typeof b.expires_in !== 'number' || typeof b.refresh_token_expires_in !== 'number') return null;
  return {
    accessToken: b.access_token,
    accessExpiresAt: now + b.expires_in * 1000,
    refreshToken: b.refresh_token,
    refreshExpiresAt: now + b.refresh_token_expires_in * 1000,
  };
}

/** One device-flow poll reply. `interval` is in seconds. */
export function pollStep(body, interval, now) {
  const b = object(body);
  if (b.error === 'authorization_pending') return { kind: 'wait', interval };
  if (b.error === 'slow_down') return { kind: 'wait', interval: typeof b.interval === 'number' ? b.interval : interval + 5 };
  if (b.error === 'access_denied') return { kind: 'denied' };
  if (b.error === 'expired_token') return { kind: 'expired' };
  const tokens = tokenPair(b, now);
  return tokens ? { kind: 'success', tokens } : { kind: 'failed' };
}

/** Only a 401 means the session is over; every other failure keeps it. */
export function refreshReply(status, body, now) {
  if (status === 401) return { kind: 'expired' };
  const tokens = status === 200 ? tokenPair(body, now) : null;
  return tokens ? { kind: 'ok', tokens } : { kind: 'unavailable' };
}

export function tokenReply(status, body) {
  const b = object(body);
  if (status === 200) {
    const expiresAt = Date.parse(b.expires_at);
    return text(b.token) && Number.isFinite(expiresAt) ? { kind: 'ok', token: b.token, expiresAt } : { kind: 'unavailable' };
  }
  if (status === 401) return { kind: 'unauthorized' };
  if (status !== 403) return { kind: 'unavailable' };
  if (b.error !== 'not_installed') return { kind: 'no-access' };
  return { kind: 'not-installed', installUrl: text(b.install_url) && b.install_url.startsWith('https://') ? b.install_url : null };
}

async function retryBusy(action) {
  for (let attempt = 1; ; attempt++) {
    try {
      return action();
    } catch (e) {
      if (attempt >= 10 || !BUSY.includes(e.code)) throw e;
      await sleepFor(attempt * 20);
    }
  }
}

/** A missing or malformed file reads as null; a file that cannot be read throws. */
async function readJsonFile(file) {
  try {
    return await retryBusy(() => JSON.parse(readFileSync(file, 'utf8')));
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return null;
    throw e;
  }
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

/** Opens the temp file now, so an unwritable folder fails before anything is spent. */
function prepareWrite(target) {
  ensureDir(dirname(target));
  const temp = `${target}.${randomUUID()}.tmp`;
  const fd = openSync(temp, 'wx', 0o600);
  let open = true;
  const close = () => {
    if (open) closeSync(fd);
    open = false;
  };
  return {
    async commit(value) {
      writeFileSync(fd, `${JSON.stringify(value)}\n`);
      fsyncSync(fd);
      close();
      await retryBusy(() => renameSync(temp, target));
    },
    discard() {
      close();
      rmSync(temp, { force: true });
    },
  };
}

async function writeJsonFile(target, value) {
  const write = prepareWrite(target);
  try {
    await write.commit(value);
  } finally {
    write.discard();
  }
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function tryCreate(file, value) {
  try {
    writeFileSync(file, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    return true;
  } catch (e) {
    // Windows answers EPERM while a just-removed file is still closing.
    if (e.code === 'EEXIST' || BUSY.includes(e.code)) return false;
    throw e;
  }
}

async function readLock(file) {
  try {
    const held = await readJsonFile(file);
    if (held && Number.isFinite(held.createdAt)) return held;
    return { createdAt: statSync(file).mtimeMs, pid: null };
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/** A second exclusive file, so two waiters never each remove a lock and take the other's new one. */
async function removeStaleLock(file) {
  const breaker = `${file}.break`;
  if (!tryCreate(breaker, { createdAt: Date.now(), pid: process.pid })) {
    const left = await readLock(breaker);
    if (left && lockIsStale(left, Date.now(), processAlive)) rmSync(breaker, { force: true });
    return;
  }
  try {
    const held = await readLock(file);
    if (held && lockIsStale(held, Date.now(), processAlive)) rmSync(file, { force: true });
  } finally {
    rmSync(breaker, { force: true });
  }
}

export async function withLock(dir, action, waitMs = LOCK_WAIT_MS) {
  ensureDir(dir);
  const file = join(dir, 'auth.lock');
  const nonce = randomUUID();
  const deadline = Date.now() + waitMs;
  while (!tryCreate(file, { pid: process.pid, createdAt: Date.now(), nonce })) {
    const held = await readLock(file);
    if (held && lockIsStale(held, Date.now(), processAlive)) await removeStaleLock(file);
    if (Date.now() >= deadline) {
      throw new Failure(EXIT.usage, `Another session is holding \`${file}\`. If no other session is running, delete it and try again.`);
    }
    await sleepFor(50 + Math.random() * 100);
  }
  try {
    return await action();
  } finally {
    if ((await readLock(file))?.nonce === nonce) rmSync(file, { force: true });
  }
}

/** Endpoints, clock and waits are parameters for tests; the CLI passes only the data folder. */
export function createClient({
  dataDir,
  serviceUrl = SERVICE_URL,
  githubUrl = 'https://github.com',
  apiUrl = 'https://api.github.com',
  lockWaitMs = LOCK_WAIT_MS,
  sleep = sleepFor,
  now = Date.now,
}) {
  const authFile = join(dataDir, 'auth.json');
  const pendingFile = join(dataDir, 'pending.json');
  const tokensDir = join(dataDir, 'tokens');
  const locked = (action) => withLock(dataDir, action, lockWaitMs);

  /** `{ status: 0 }` stands for no reply at all. */
  async function request(url, { method = 'POST', body, bearer } = {}) {
    const headers = { Accept: 'application/json', 'User-Agent': 'port-plugin' };
    if (body) headers['Content-Type'] = 'application/json';
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    try {
      const response = await fetch(url, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      return { status: response.status, body: await response.json().catch(() => null) };
    } catch {
      return { status: 0, body: null };
    }
  }

  async function readAuth() {
    const a = await readJsonFile(authFile);
    const valid = a && a.version === STORE_VERSION && text(a.accessToken) && text(a.refreshToken) && text(a.login) && Number.isInteger(a.userId) && Number.isFinite(a.accessExpiresAt) && Number.isFinite(a.refreshExpiresAt);
    return valid ? a : null;
  }

  async function requireAuth() {
    const auth = await readAuth();
    if (!auth) throw new Failure(EXIT.signedOut, SIGNED_OUT);
    return auth;
  }

  function deleteSession() {
    rmSync(authFile, { force: true });
    rmSync(tokensDir, { recursive: true, force: true });
  }

  /** A usable session; `rejected` is a user token the service refused. */
  async function session(rejected) {
    const usable = (a) => a.accessToken !== rejected && hasTimeLeft(a.accessExpiresAt, now());
    const stored = await requireAuth();
    if (usable(stored)) return stored;
    return locked(async () => {
      const auth = await requireAuth();
      if (usable(auth)) return auth;
      if (auth.refreshExpiresAt <= now()) {
        deleteSession();
        throw new Failure(EXIT.signedOut, SESSION_EXPIRED);
      }
      const write = prepareWrite(authFile);
      try {
        const reply = await request(`${serviceUrl}/refresh`, { body: { refresh_token: auth.refreshToken } });
        const result = refreshReply(reply.status, reply.body, now());
        if (result.kind === 'expired') {
          deleteSession();
          throw new Failure(EXIT.signedOut, SESSION_EXPIRED);
        }
        if (result.kind !== 'ok') throw new Failure(EXIT.unavailable, SERVICE_DOWN);
        const next = { ...auth, ...result.tokens };
        await write.commit(next);
        return next;
      } finally {
        write.discard();
      }
    });
  }

  async function token(repo) {
    const parsed = parseRepo(repo);
    if (!parsed) throw new Failure(EXIT.usage, '--repo must be owner/name.');
    const slug = `${parsed.owner}/${parsed.name}`;
    const cacheFile = join(tokensDir, `${parsed.owner}+${parsed.name}.json`.toLowerCase());
    const { userId } = await requireAuth();
    const cached = await readJsonFile(cacheFile);
    if (cached && text(cached.token) && cached.userId === userId && hasTimeLeft(cached.expiresAt, now())) {
      return { token: cached.token, expiresAt: cached.expiresAt };
    }
    const mint = async (auth) => {
      const reply = await request(`${serviceUrl}/token`, { body: { repo: slug }, bearer: auth.accessToken });
      return tokenReply(reply.status, reply.body);
    };
    let auth = await session();
    let result = await mint(auth);
    if (result.kind === 'unauthorized') {
      auth = await session(auth.accessToken);
      result = await mint(auth);
    }
    if (result.kind === 'unauthorized') throw new Failure(EXIT.signedOut, SIGN_IN_REFUSED);
    if (result.kind === 'not-installed') {
      throw new Failure(EXIT.notInstalled, `port isn't installed on ${slug}.${result.installUrl ? ` Install it: ${result.installUrl}` : ''}`);
    }
    if (result.kind === 'no-access') throw new Failure(EXIT.noAccess, `Your GitHub account needs write access to ${slug}.`);
    if (result.kind !== 'ok') throw new Failure(EXIT.unavailable, SERVICE_DOWN);
    const { token: minted, expiresAt } = result;
    await locked(async () => {
      // A sign-out or account switch during the request leaves nothing to cache.
      if ((await readAuth())?.userId === auth.userId) await writeJsonFile(cacheFile, { token: minted, expiresAt, userId: auth.userId });
    });
    return { token: minted, expiresAt };
  }

  async function status() {
    const auth = await readAuth();
    if (!auth) throw new Failure(EXIT.signedOut, SIGNED_OUT);
    if (auth.refreshExpiresAt <= now()) throw new Failure(EXIT.signedOut, SESSION_EXPIRED);
    return signedInLine(auth.login);
  }

  async function signIn() {
    const { status: code, body } = await request(`${githubUrl}/login/device/code`, { body: { client_id: CLIENT_ID } });
    const b = object(body);
    if (code !== 200 || !text(b.device_code) || !text(b.user_code) || !text(b.verification_uri)) {
      throw new Failure(EXIT.unavailable, GITHUB_DOWN);
    }
    const expiresIn = typeof b.expires_in === 'number' ? b.expires_in : 900;
    await writeJsonFile(pendingFile, {
      deviceCode: b.device_code,
      userCode: b.user_code,
      verificationUri: b.verification_uri,
      interval: typeof b.interval === 'number' ? b.interval : 5,
      expiresAt: now() + expiresIn * 1000,
    });
    return `Open ${b.verification_uri} and enter ${b.user_code}. The code expires in ${Math.round(expiresIn / 60)} minutes.`;
  }

  async function fetchUser(accessToken) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { status: code, body } = await request(`${apiUrl}/user`, { method: 'GET', bearer: accessToken });
      const b = object(body);
      if (code === 200 && Number.isInteger(b.id) && text(b.login)) return { userId: b.id, login: b.login };
      if (attempt < 3) await sleep(attempt * 1000);
    }
    throw new Failure(EXIT.unavailable, "GitHub isn't responding. Run `/port:sign-in` to try again.");
  }

  /** False once a sign-out or a newer sign-in has taken this code's `pending.json`. */
  const isPending = async (deviceCode) => (await readJsonFile(pendingFile))?.deviceCode === deviceCode;

  async function dropPending(deviceCode) {
    if (await isPending(deviceCode)) rmSync(pendingFile, { force: true });
  }

  /** Runs `action` under the lock, unless the sign-in was cancelled meanwhile. */
  const whilePending = (deviceCode, action) =>
    locked(async () => {
      if (!(await isPending(deviceCode))) throw new Failure(EXIT.signedOut, SIGN_IN_CANCELLED);
      await action();
    });

  async function finishSignIn(tokens, deviceCode) {
    let user;
    try {
      user = await fetchUser(tokens.accessToken);
    } catch (e) {
      // The device code is spent, so there is nothing left to wait for.
      await dropPending(deviceCode);
      throw e;
    }
    await whilePending(deviceCode, async () => {
      rmSync(tokensDir, { recursive: true, force: true });
      await writeJsonFile(authFile, { version: STORE_VERSION, ...tokens, ...user });
      rmSync(pendingFile, { force: true });
    });
    return signedInLine(user.login);
  }

  async function endSignIn(deviceCode, message) {
    await dropPending(deviceCode);
    throw new Failure(EXIT.signedOut, message);
  }

  async function waitSignIn() {
    const pending = await readJsonFile(pendingFile);
    if (!pending) return status();
    const deadline = now() + SIGN_IN_WAIT_MS;
    let { interval } = pending;
    for (;;) {
      if (now() >= pending.expiresAt) await endSignIn(pending.deviceCode, 'The code expired. Run `/port:sign-in` for a new one.');
      if (now() + interval * 1000 > deadline) throw new Failure(EXIT.pending, 'Waiting for you to approve port on GitHub.');
      await sleep(interval * 1000);
      const reply = await request(`${githubUrl}/login/oauth/access_token`, {
        body: { client_id: CLIENT_ID, device_code: pending.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' },
      });
      // No usable reply keeps polling until the code expires.
      if (reply.status !== 200 || !reply.body) continue;
      const step = pollStep(reply.body, interval, now());
      if (step.kind === 'success') return finishSignIn(step.tokens, pending.deviceCode);
      if (step.kind === 'denied') await endSignIn(pending.deviceCode, 'Sign-in was declined on GitHub. Run `/port:sign-in` to try again.');
      if (step.kind === 'expired') await endSignIn(pending.deviceCode, 'The code expired. Run `/port:sign-in` for a new one.');
      if (step.kind === 'failed') await endSignIn(pending.deviceCode, 'GitHub refused the sign-in. Run `/port:sign-in` to try again.');
      if (step.interval !== interval) {
        interval = step.interval;
        await whilePending(pending.deviceCode, () => writeJsonFile(pendingFile, { ...pending, interval }));
      }
    }
  }

  async function signOut() {
    await locked(async () => {
      deleteSession();
      rmSync(pendingFile, { force: true });
      // A killed write can leave a temp file holding tokens.
      for (const name of readdirSync(dataDir)) if (name.endsWith('.tmp')) rmSync(join(dataDir, name), { force: true });
    });
    return 'Signed out. The tokens on this machine are deleted.';
  }

  return { status, signIn, waitSignIn, signOut, session, token };
}

const USAGE = 'Usage: github-token.mjs <sign-in [--wait] | status | sign-out | token --repo <owner/name> [--json]> [--data <dir>]';

export function parseArgs(argv) {
  const args = { command: argv[0], wait: false, json: false, repo: undefined, data: undefined };
  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--wait' && args.command === 'sign-in') args.wait = true;
    else if (flag === '--json' && args.command === 'token') args.json = true;
    else if (flag === '--repo' && args.command === 'token') args.repo = argv[++i] ?? '';
    else if (flag === '--data') args.data = argv[++i] ?? '';
    else throw new Failure(EXIT.usage, USAGE);
  }
  if (!['sign-in', 'status', 'sign-out', 'token'].includes(args.command)) throw new Failure(EXIT.usage, USAGE);
  return args;
}

async function run(argv) {
  const args = parseArgs(argv);
  const client = createClient({ dataDir: resolveDataDir(args.data, process.env.CLAUDE_PLUGIN_DATA) });
  if (args.command === 'status') return client.status();
  if (args.command === 'sign-out') return client.signOut();
  if (args.command === 'sign-in') return args.wait ? client.waitSignIn() : client.signIn();
  const { token, expiresAt } = await client.token(args.repo);
  return args.json ? JSON.stringify({ token, expires_at: new Date(expiresAt).toISOString() }) : token;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // `exitCode`, not `exit`: exiting with a request's socket open can crash Node on Windows.
  try {
    console.log(await run(process.argv.slice(2)));
  } catch (e) {
    console.error(e instanceof Failure ? e.message : `github-token: ${e.code ?? e.name}${e.path ? ` ${e.path}` : ''}`);
    process.exitCode = e instanceof Failure ? e.code : EXIT.usage;
  }
}
