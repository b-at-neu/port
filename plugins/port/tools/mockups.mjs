#!/usr/bin/env node
// Headless mockup capture for /port:scope: saves a light and a dark PNG beside each HTML file, or names the paths to save to when no browser is found.
import { spawn } from 'node:child_process';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const CAPTURE_TIMEOUT_MS = 30_000;
const THEMES = ['light', 'dark'];

/** Ordered browser candidates: absolute paths, or bare names for a PATH lookup. */
export function browserCandidates(platform, env, home) {
  if (platform === 'darwin') {
    const apps = ['Google Chrome', 'Chromium', 'Microsoft Edge'];
    return ['/Applications', join(home, 'Applications')].flatMap((dir) =>
      apps.map((app) => join(dir, `${app}.app`, 'Contents', 'MacOS', app)),
    );
  }
  if (platform === 'win32') {
    const rels = [
      join('Google', 'Chrome', 'Application', 'chrome.exe'),
      join('Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join('Chromium', 'Application', 'chrome.exe'),
    ];
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    return roots.flatMap((dir) => rels.map((rel) => join(dir, rel)));
  }
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
}

/** The first candidate `exists` accepts, or null. */
export function resolveBrowser(candidates, exists) {
  return candidates.find((c) => exists(c)) ?? null;
}

/** A bare name searched on PATH (with `.exe` on Windows), or an absolute path checked as is. */
function existsOnSystem(candidate) {
  if (isAbsolute(candidate)) return existsSync(candidate);
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  return (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) =>
    exts.some((ext) => {
      const file = join(dir, candidate + ext);
      return existsSync(file) && statSync(file).isFile();
    }),
  );
}

/** The PNG written beside an HTML file for one colour scheme. */
export function pngFor(html, theme) {
  return html.replace(/\.html?$/i, `.${theme}.png`);
}

/** Browser arguments: one browser driven over a pipe, network blackholed. */
export function captureArgs({ width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT } = {}) {
  return [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--remote-debugging-pipe',
    '--proxy-server=127.0.0.1:9',
    `--user-data-dir=${join(tmpdir(), 'port-mockups')}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ];
}

/** Why a page's layout metrics mean the capture is unusable, or null when it fits. */
export function overflowFailure({ contentWidth, contentHeight, viewportWidth, viewportHeight }, scrolls) {
  if (contentWidth > viewportWidth) {
    return `scrolls sideways: the content is ${contentWidth}px wide in a ${viewportWidth}px window. Fit it to the width.`;
  }
  if (!scrolls && contentHeight > viewportHeight) {
    return `scrolls vertically: the content is ${contentHeight}px tall in a window ${viewportHeight}px high. Fit it, or pass --scrolls if this screen scrolls in the finished app.`;
  }
  return null;
}

/** A minimal DevTools-protocol client over the browser's fd 3 / fd 4 pipe (NUL-terminated JSON). */
function connect(child) {
  const pending = new Map();
  const listeners = [];
  let nextId = 1;
  let buffer = '';
  let dead = null;
  const fail = (reason) => {
    dead ??= reason;
    for (const { reject } of pending.values()) reject(new Error(dead));
    pending.clear();
  };
  child.stdio[3]?.on('error', () => fail('browser exited'));
  child.stdio[4]?.on('error', () => fail('browser exited'));
  child.stdio[4]?.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id !== undefined) {
        const waiter = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) waiter?.reject(new Error(message.error.message));
        else waiter?.resolve(message.result);
      } else for (const listener of listeners) listener(message);
    }
  });
  child.on('exit', () => fail('browser exited'));
  child.on('error', (e) => fail(e.code === 'ENOENT' ? `browser not found: ${child.spawnfile}` : e.message));
  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      return new Promise((resolvePromise, reject) => {
        if (dead) return reject(new Error(dead));
        pending.set(id, { resolve: resolvePromise, reject });
        child.stdio[3]?.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
      });
    },
    once(method, sessionId) {
      return new Promise((resolvePromise) => {
        const listener = (message) => {
          if (message.method !== method || message.sessionId !== sessionId) return;
          listeners.splice(listeners.indexOf(listener), 1);
          resolvePromise(message.params);
        };
        listeners.push(listener);
      });
    },
  };
}

/** Capture one file in one colour scheme: the PNG buffer and the layout metrics. */
async function shoot(cdp, html, theme, size) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: true }, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] }, sessionId);
    await cdp.send('Page.enable', {}, sessionId);
    const loaded = cdp.once('Page.loadEventFired', sessionId);
    await cdp.send('Page.navigate', { url: pathToFileURL(resolve(html)).href }, sessionId);
    await loaded;
    const m = await cdp.send('Page.getLayoutMetrics', {}, sessionId);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    return {
      png: Buffer.from(data, 'base64'),
      metrics: {
        contentWidth: Math.ceil(m.cssContentSize.width),
        contentHeight: Math.ceil(m.cssContentSize.height),
        viewportWidth: m.cssLayoutViewport.clientWidth,
        viewportHeight: m.cssLayoutViewport.clientHeight,
      },
    };
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out after 30s')), CAPTURE_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Both captures of one file; returns the failure reason, or null. */
async function captureFile(cdp, html, size, scrolls) {
  const shots = {};
  for (const theme of THEMES) {
    const { png, metrics } = await shoot(cdp, html, theme, size);
    writeFileSync(pngFor(html, theme), png);
    shots[theme] = { png, metrics };
    console.log(`ok    ${pngFor(html, theme)}`);
  }
  const overflow = overflowFailure(shots.light.metrics, scrolls);
  if (overflow) return overflow;
  if (shots.light.png.equals(shots.dark.png)) {
    return 'the dark capture is identical to the light one. Give it dark styles under @media (prefers-color-scheme: dark).';
  }
  return null;
}

async function capture(argv) {
  const usage = 'usage: node mockups.mjs capture <file.html>... [--width <px>] [--height <px>] [--browser <path>] [--scrolls]';
  const files = [];
  const size = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  let browser = null;
  let scrolls = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--width' || a === '--height') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) {
        console.error(`FAIL  ${a} needs a positive integer. ${usage}`);
        process.exit(1);
      }
      size[a.slice(2)] = n;
    } else if (a === '--browser') browser = argv[++i];
    else if (a === '--scrolls') scrolls = true;
    else if (a.startsWith('--')) {
      console.error(`FAIL  unrecognized argument '${a}'. ${usage}`);
      process.exit(1);
    } else files.push(a);
  }
  if (files.length === 0) {
    console.error(`FAIL  capture needs at least one HTML file. ${usage}`);
    process.exit(1);
  }

  const bad = files.filter((f) => !/\.html?$/i.test(f) || !existsSync(f));
  if (bad.length > 0) {
    for (const f of bad) {
      console.error(`FAIL  ${f} — ${/\.html?$/i.test(f) ? 'file not found' : 'not an .html file'}`);
    }
    process.exit(1);
  }

  const found = browser ?? resolveBrowser(browserCandidates(process.platform, process.env, homedir()), existsOnSystem);
  if (found === null) {
    console.log('NO-BROWSER no Chrome, Chromium or Edge found');
    for (const f of files) for (const theme of THEMES) console.log(`SAVE ${pngFor(f, theme)}`);
    process.exit(3);
  }

  const child = spawn(found, captureArgs(size), { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const cdp = connect(child);
  let failed = false;
  for (const html of files) {
    try {
      const reason = await withTimeout(captureFile(cdp, html, size, scrolls));
      if (reason) {
        failed = true;
        console.error(`FAIL  ${html} — ${reason}`);
      }
    } catch (e) {
      failed = true;
      console.error(`FAIL  ${html} — ${e.message.split('\n')[0]}`);
      if (e.message === 'browser exited' || e.message.startsWith('browser not found')) break;
    }
  }
  await cdp.send('Browser.close').catch(() => {});
  child.kill();
  process.exit(failed ? 1 : 0);
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'capture') return capture(rest);
  console.error(`FAIL  unrecognized mode ${JSON.stringify(mode)}. usage: node mockups.mjs capture <file.html>...`);
  process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
