#!/usr/bin/env node
// Headless mockup capture for /port:scope, self-contained. `capture <file.html>...` saves a PNG
// beside each HTML file using a local Chrome, Chromium or Edge; with none installed it names the
// PNG paths the human should save a screenshot to instead.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const CAPTURE_TIMEOUT_MS = 30_000;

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

/** The PNG written beside an HTML file. */
export function pngFor(html) {
  return html.replace(/\.html?$/i, '.png');
}

/** Browser arguments: script off, network blackholed, one screenshot of one page. */
export function captureArgs(html, png, { width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT } = {}) {
  return [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--blink-settings=scriptEnabled=false',
    '--proxy-server=127.0.0.1:9',
    `--user-data-dir=${join(tmpdir(), 'port-mockups')}`,
    `--window-size=${width},${height}`,
    `--screenshot=${resolve(png)}`,
    pathToFileURL(resolve(html)).href,
  ];
}

function capture(argv) {
  const usage = 'usage: node mockups.mjs capture <file.html>... [--width <px>] [--height <px>] [--browser <path>]';
  const files = [];
  const size = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  let browser = null;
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
    for (const f of files) console.log(`SAVE ${pngFor(f)}`);
    process.exit(3);
  }

  let failed = false;
  for (const html of files) {
    const png = pngFor(html);
    try {
      execFileSync(found, captureArgs(html, png, size), { stdio: 'ignore', timeout: CAPTURE_TIMEOUT_MS });
      if (!existsSync(png)) throw new Error('the browser exited without writing the PNG');
      console.log(`ok    ${png}`);
    } catch (e) {
      failed = true;
      const reason = e.code === 'ENOENT' ? `browser not found: ${found}` : e.code === 'ETIMEDOUT' ? 'timed out after 30s' : e.message.split('\n')[0];
      console.error(`FAIL  ${html} — ${reason}`);
    }
  }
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
