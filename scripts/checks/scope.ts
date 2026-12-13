import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

export default async function ({ expect }: Reporter) {
  const mockupsRel = 'plugins/port/tools/mockups.mjs';
  const mod: any = await import(pathToFileURL(join(root, mockupsRel)).href);

  // --- Browser discovery: each platform's candidates, in order, and the no-browser branch. ---
  {
    const linux = mod.browserCandidates('linux', {}, '/home/u');
    expect(linux[0] === 'google-chrome' && linux.includes('chromium') && linux.at(-1) === 'microsoft-edge-stable', 'scope-mockups-browser', `linux candidates are not Chrome-first PATH names ending in Edge: ${JSON.stringify(linux)}`);

    const mac = mod.browserCandidates('darwin', {}, '/Users/u').map((c: string) => c.replaceAll('\\', '/'));
    expect(mac[0].endsWith('Google Chrome.app/Contents/MacOS/Google Chrome') && mac.some((c: string) => c.endsWith('/Users/u/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')), 'scope-mockups-browser', `darwin candidates miss /Applications Chrome first or ~/Applications: ${JSON.stringify(mac)}`);

    const win = mod.browserCandidates('win32', { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\LA' }, 'C:\\Users\\u');
    const winText = win.join('\n');
    expect(winText.includes('PF86') && winText.includes('LA') && winText.includes('chrome.exe') && winText.includes('msedge.exe'), 'scope-mockups-browser', `win32 candidates miss ProgramFiles(x86), LOCALAPPDATA, chrome.exe or msedge.exe: ${JSON.stringify(win)}`);
    expect(mod.browserCandidates('win32', {}, 'C:\\Users\\u').length === 0, 'scope-mockups-browser', 'win32 candidates are not empty when no environment root is set');

    expect(mod.resolveBrowser(['a', 'b'], () => false) === null, 'scope-mockups-browser', 'resolveBrowser did not return null when nothing exists — the NO-BROWSER branch is unreachable');
    expect(mod.resolveBrowser(['a', 'b'], (c: string) => c === 'b') === 'b', 'scope-mockups-browser', 'resolveBrowser did not return the first existing candidate');
  }

  // --- Capture arguments: browser driven over a pipe, network blackholed, size. ---
  {
    const args: string[] = mod.captureArgs({ width: 900, height: 600 });
    expect(args.includes('--headless=new'), 'scope-mockups-args', 'captureArgs does not run headless');
    expect(args.includes('--remote-debugging-pipe'), 'scope-mockups-args', 'captureArgs does not open the debugging pipe');
    expect(!args.some((a) => a.startsWith('--screenshot')), 'scope-mockups-args', 'captureArgs still takes a one-shot --screenshot');
    expect(args.some((a) => a.startsWith('--proxy-server=127.0.0.1:')), 'scope-mockups-args', 'captureArgs does not blackhole the network');
    expect(args.includes('--window-size=900,600'), 'scope-mockups-args', 'captureArgs ignores the requested window size');
    expect(mod.pngFor('a/b.html', 'light') === 'a/b.light.png' && mod.pngFor('a/b.htm', 'dark') === 'a/b.dark.png', 'scope-mockups-args', 'pngFor does not name the light and dark PNGs beside the file');
  }

  // --- Overflow: sideways always fails, vertical unless the screen scrolls. ---
  {
    const fit = { contentWidth: 1280, contentHeight: 800, viewportWidth: 1280, viewportHeight: 800 };
    expect(mod.overflowFailure(fit, false) === null, 'scope-mockups-overflow', 'overflowFailure fails a page that fits');
    expect(/sideways/.test(mod.overflowFailure({ ...fit, contentWidth: 1281 }, false) ?? ''), 'scope-mockups-overflow', 'overflowFailure misses content one pixel too wide');
    expect(/vertically/.test(mod.overflowFailure({ ...fit, contentHeight: 1130 }, false) ?? ''), 'scope-mockups-overflow', 'overflowFailure misses content too tall');
    expect(mod.overflowFailure({ ...fit, contentHeight: 1130 }, true) === null, 'scope-mockups-overflow', 'overflowFailure refuses a tall page the screen is allowed to scroll');
    expect(/sideways/.test(mod.overflowFailure({ ...fit, contentWidth: 1500 }, true) ?? ''), 'scope-mockups-overflow', 'overflowFailure lets --scrolls excuse sideways overflow');
  }

  // --- The CLI: a browser that is not there is a FAIL line, never a crash or a silent success. ---
  {
    const dir = join(root, '.temp', 'scope-check');
    const spawn = (args: string[]) => spawnSync(process.execPath, [join(root, mockupsRel), 'capture', ...args], { encoding: 'utf8' });
    mkdirSync(dir, { recursive: true });
    const html = join(dir, '01-a.html');
    writeFileSync(html, '<!doctype html><title>a</title>');
    const missing = spawn(['--browser', join(dir, 'no-such-browser'), html]);
    expect(missing.status === 1 && /^FAIL /m.test(missing.stderr), 'scope-mockups-cli', `a missing browser did not exit 1 with a FAIL line: ${missing.status} ${missing.stderr}`);
    const notHtml = spawn(['--browser', join(dir, 'no-such-browser'), join(root, 'plugins/port/skills/scope/SKILL.md')]);
    expect(notHtml.status === 1 && /not an \.html file/.test(notHtml.stderr), 'scope-mockups-cli', `a non-.html input was not refused: ${notHtml.status} ${notHtml.stderr}`);
    const none = spawn([]);
    expect(none.status === 1 && /^FAIL /m.test(none.stderr), 'scope-mockups-cli', `capture with no files did not exit 1 with a FAIL line: ${none.status} ${none.stderr}`);
  }

  // --- The scope skill's rails, pinned as phrases. ---
  {
    const rel = 'plugins/port/skills/scope/SKILL.md';
    const text = readFileSync(join(root, rel), 'utf8');
    const headings = ['## 1. Reading', '## 2. Specifics', '## 3. Build proposal', '## 4. Mockups', '## 5. Sized breakdown'];
    const positions = headings.map((h) => text.indexOf(h));
    expect(positions.every((p, i) => p !== -1 && (i === 0 || p > positions[i - 1])), 'scope-skill', `${rel} lacks the five step headings in order: ${headings.join(', ')}`);
    const pins: [string, string][] = [
      ['**Create no issues before approval.**', 'the no-issues-before-approval rule'],
      ['approve and move on?', 'the approve-gate question'],
      ['Only **Approve** advances', 'the approve-gate sentence'],
      ['${CLAUDE_PLUGIN_ROOT}/tools/mockups.mjs', 'the mockup capture tool'],
      ['screenshots .temp/mockups/<slug>/manifest.json --key <slug>', 'the --key publish call'],
      ['A UI row with none is not offered for approval', 'the mockup-less UI row rule'],
      ['## Mockups', 'the Mockups section'],
      ['## Size', 'the Size section'],
      ['`modules.scope`', 'the modules.scope preflight'],
      ['prefers-color-scheme: dark', 'the dark-styles rule'],
      ['--scrolls', 'the scrolling-screen flag'],
      ['(dark)', 'the dark manifest entry'],
    ];
    for (const [needle, what] of pins) {
      expect(text.includes(needle), 'scope-skill', `${rel} no longer carries ${what}: '${needle}'`);
    }
    const allowed = /^allowed-tools:\s*(.*)$/m.exec(text)?.[1] ?? '';
    expect(allowed !== '' && !allowed.includes('Bash(gh'), 'scope-skill', `${rel}'s allowed-tools grants Bash(gh — gh runs only as a plugin tool's child process`);
  }
}
