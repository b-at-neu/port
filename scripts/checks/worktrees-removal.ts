import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync, symlinkSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

// Checks cross-platform worktree removal: longpaths handling, an fs.rmSync fallback for a
// half-succeeded git worktree remove, an orphan scan, and a cross-platform purge mode.
export default async function ({ expect, fail, note, ok }: Reporter) {
  const scriptPath = join(root, 'plugins/port/tools/worktrees.mjs');
  const { fallbackDecision, classifyRemovalFailure, orphanVerdict, longPathAdvisory, pathKey, stripExtendedPrefix, removeWorktree } =
    await import(pathToFileURL(scriptPath).href);

  // --- Pure cases --------------------------------------------------------------
  // guard: a moved HEAD falling back instead of aborting, or an unreadable `.git` read as an orphan.
  {
    const fdCases: [string, Record<string, unknown>, { action: string; reason?: string }][] = [
      ['dir gone → done', { dirExists: false, stillRegistered: true, headNow: 'a', headClassified: 'a' }, { action: 'done' }],
      ['dir gone, already deregistered too → done', { dirExists: false, stillRegistered: false, headNow: null, headClassified: 'a' }, { action: 'done' }],
      ['dir present, deregistered → fallback (the half-removal case)', { dirExists: true, stillRegistered: false, headNow: null, headClassified: 'a' }, { action: 'fallback' }],
      ['dir present, still registered, HEAD unchanged → fallback', { dirExists: true, stillRegistered: true, headNow: 'a', headClassified: 'a' }, { action: 'fallback' }],
      ['dir present, still registered, HEAD moved → abort', { dirExists: true, stillRegistered: true, headNow: 'b', headClassified: 'a' }, { action: 'abort', reason: 'changed during removal' }],
    ];
    for (const [label, input, expected] of fdCases) {
      const got = fallbackDecision(input);
      expect(!(got.action !== expected.action || (expected.reason !== undefined && got.reason !== expected.reason)), 'worktrees-removal-pure', `fallbackDecision — ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
    }

    const crfCases: [string, string][] = [
      ['EBUSY', 'file-in-use'], ['EPERM', 'file-in-use'], ['EACCES', 'file-in-use'], ['ENOTEMPTY', 'file-in-use'],
      ['ENAMETOOLONG', 'long-path'],
      ['EWEIRD', 'unknown'],
    ];
    for (const [code, expected] of crfCases) {
      const got = classifyRemovalFailure(code);
      expect(!(got !== expected), 'worktrees-removal-pure', `classifyRemovalFailure(${code}): expected ${expected}, got ${got}`);
    }

    const ovCases: [string, Record<string, unknown>, string][] = [
      ['a .git directory is an independent repository, never ours', { gitEntry: 'dir', gitdirTargetExists: false }, 'skip'],
      ['a .git file whose gitdir target exists is still registered', { gitEntry: 'file', gitdirTargetExists: true }, 'skip'],
      ['a .git file whose gitdir target is missing is a stale half-removal', { gitEntry: 'file', gitdirTargetExists: false }, 'orphan'],
      ['an unreadable .git fails toward skip, never deleted on an uncertain fact', { gitEntry: 'unreadable', gitdirTargetExists: false }, 'skip'],
      ['no .git at all is an orphan', { gitEntry: 'none', gitdirTargetExists: false }, 'orphan'],
    ];
    for (const [label, input, expected] of ovCases) {
      const got = orphanVerdict(input);
      expect(!(got !== expected), 'worktrees-removal-pure', `orphanVerdict — ${label}: expected ${expected}, got ${got}`);
    }

    const lpaCases: [string, Record<string, unknown>, 'advisory' | null][] = [
      ['win32, longpaths unset → advisory', { platform: 'win32', longpaths: null }, 'advisory'],
      ['win32, longpaths already true → none', { platform: 'win32', longpaths: 'true' }, null],
      ["linux, longpaths unset → none (not this platform's problem)", { platform: 'linux', longpaths: null }, null],
    ];
    for (const [label, input, expected] of lpaCases) {
      const got = longPathAdvisory(input);
      const matches = expected === 'advisory' ? typeof got === 'string' && got.length > 0 : got === null;
      expect(matches, 'worktrees-removal-pure', `longPathAdvisory — ${label}: got ${JSON.stringify(got)}`);
    }

    // pathKey case-folds only on win32 — asserted against this run's own platform rather than faked.
    const equalHere = pathKey('/Repo/Path') === pathKey('/repo/path');
    const expectEqual = process.platform === 'win32';
    expect(!(equalHere !== expectEqual), 'worktrees-removal-pure', `pathKey: expected case-fold=${expectEqual} on ${process.platform}, got ${equalHere}`);

    // stripExtendedPrefix is pure string manipulation, independent of the
    // host OS, so it is asserted on every platform rather than gated to win32.
    const sepCases: [string, string, string][] = [
      ['UNC extended prefix', '\\\\?\\UNC\\server\\share\\dir', '\\\\server\\share\\dir'],
      ['local extended prefix', '\\\\?\\C:\\Users\\x\\dir', 'C:\\Users\\x\\dir'],
      ['already plain → no-op', 'C:\\Users\\x\\dir', 'C:\\Users\\x\\dir'],
      ['POSIX path → no-op', '/repo/path', '/repo/path'],
    ];
    for (const [label, input, expected] of sepCases) {
      const got = stripExtendedPrefix(input);
      expect(!(got !== expected), 'worktrees-removal-pure', `stripExtendedPrefix — ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
    }
  }

  // --- Injected-failure orchestration -------------------------------------------
  // guard: removeWorktree silently dropping its own fallback call to rmSync.
  {
    const calls: string[] = [];
    const result = removeWorktree('/main', { path: '/main/.claude/worktrees/x', head: 'abc' }, {
      git: (args: string[]) => (args.includes('remove')
        ? { ok: false, stdout: '', stderr: "fatal: unable to unlink 'foo': Invalid argument\n" }
        : { ok: true, stdout: '', stderr: '' }),
      existsSync: () => true,
      rmSync: (p: string) => { calls.push(p); },
      listPorcelain: () => [],
    });
    expect(!(calls.length !== 1 || calls[0] !== '/main/.claude/worktrees/x' || result.removedBy !== 'fallback' || !result.removed || !result.gitError), 'worktrees-removal-orchestration', `git fails, dir remains: expected one rmSync call on the exact path and removedBy 'fallback', got calls=${JSON.stringify(calls)} result=${JSON.stringify(result)}`);
  }
  {
    const err = Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' });
    const result = removeWorktree('/main', { path: '/x', head: 'abc' }, {
      git: () => ({ ok: false, stdout: '', stderr: 'fatal: boom\n' }),
      existsSync: () => true,
      rmSync: () => { throw err; },
      listPorcelain: () => [],
    });
    expect(!(result.removed !== false || result.cause !== 'file-in-use'), 'worktrees-removal-orchestration', `rmSync EBUSY: expected removed:false, cause:'file-in-use', got ${JSON.stringify(result)}`);
  }
  {
    let rmCalled = false;
    const result = removeWorktree('/main', { path: '/x', head: 'abc' }, {
      git: () => ({ ok: true, stdout: '', stderr: '' }),
      existsSync: () => false,
      rmSync: () => { rmCalled = true; },
      listPorcelain: () => [],
    });
    expect(!(rmCalled || !result.removed || result.removedBy !== 'git'), 'worktrees-removal-orchestration', `git succeeds, dir gone: expected rmSync never called and removedBy 'git', got rmCalled=${rmCalled} result=${JSON.stringify(result)}`);
  }
  {
    let rmCalled = false;
    const result = removeWorktree('/main', { path: '/x', head: 'abc' }, {
      git: () => ({ ok: false, stdout: '', stderr: 'fatal: boom\n' }),
      existsSync: () => true,
      rmSync: () => { rmCalled = true; },
      listPorcelain: () => [{ path: '/x', head: 'def' }],
    });
    expect(!(rmCalled || result.removed !== false || result.cause !== null), 'worktrees-removal-orchestration', `HEAD moved: expected rmSync never called and removed:false, cause:null, got rmCalled=${rmCalled} result=${JSON.stringify(result)}`);
  }

  // --- Real-git end-to-end fixture ----------------------------------------------
  // guard: a long-path, read-only, or junctioned dependency tree surviving reclaim, or removal following a junction outside the worktree.
  {
    const fixture = mkdtempSync(join(tmpdir(), 'port-worktrees-removal-'));
    const storeDir = mkdtempSync(join(tmpdir(), 'port-worktrees-removal-store-'));
    const sentinel = join(storeDir, 'sentinel.txt');
    const emptyConfigPath = join(storeDir, 'empty.gitconfig');
    writeFileSync(sentinel, 'sentinel');
    writeFileSync(emptyConfigPath, '');

    // Runner-level `core.longpaths` (or any machine config) must not mask
    // this script's own route: an isolated env with no system/global config.
    const fixtureEnv = () => {
      const e = { ...process.env };
      delete e.GIT_DIR;
      delete e.GIT_WORK_TREE;
      delete e.GIT_INDEX_FILE;
      e.GIT_CONFIG_NOSYSTEM = '1';
      e.GIT_CONFIG_GLOBAL = emptyConfigPath;
      return e;
    };
    const runGit = (args: string[], cwd: string) => spawnSync('git', args, { cwd, env: fixtureEnv(), encoding: 'utf8' });
    const must = (res: ReturnType<typeof runGit>, step: string) => {
      if (res.status !== 0) throw new Error(`${step} failed: ${res.stderr || res.stdout}`);
    };

    try {
      must(runGit(['init', '-b', 'dev'], fixture), 'git init');
      writeFileSync(join(fixture, '.gitignore'), 'node_modules/\n');
      must(runGit(['add', '.gitignore'], fixture), 'git add .gitignore');
      must(runGit(['-c', 'user.name=Port Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-m', 'chore: fixture init'], fixture), 'git commit');

      mkdirSync(join(fixture, '.claude'), { recursive: true });
      writeFileSync(join(fixture, '.claude', 'port.config.json'), JSON.stringify({ repo: 'example/fixture', branches: { integration: 'dev' } }));

      must(runGit(['worktree', 'add', '--detach', '.claude/worktrees/agent-fixture', 'dev'], fixture), 'git worktree add');

      const wt = join(fixture, '.claude', 'worktrees', 'agent-fixture');
      const nm = join(wt, 'node_modules');
      mkdirSync(nm, { recursive: true });

      // A nested path whose absolute length exceeds 300 characters.
      let deep = nm;
      const segment = 'x'.repeat(40);
      while (deep.length < 310) deep = join(deep, segment);
      mkdirSync(deep, { recursive: true });
      writeFileSync(join(deep, 'f.txt'), 'deep');

      // A read-only file.
      const roFile = join(nm, 'readonly.txt');
      writeFileSync(roFile, 'ro');
      chmodSync(roFile, 0o444);

      // A junction pointing outside the worktree, at a sibling directory
      // holding the sentinel — removal must never traverse through it.
      symlinkSync(storeDir, join(nm, 'linked'), 'junction');

      // An untracked directory with no `.git` at all, beside the registered
      // worktree — nothing correlates it, so it must surface as an orphan.
      const orphanDir = join(fixture, '.claude', 'worktrees', 'orphan-fixture');
      mkdirSync(join(orphanDir, 'node_modules'), { recursive: true });

      const reclaimRes = spawnSync(process.execPath, [scriptPath, 'reclaim', '--offline', '--json'], { cwd: fixture, env: fixtureEnv(), encoding: 'utf8' });
      let parsed: any = null;
      try {
        parsed = JSON.parse(reclaimRes.stdout);
      } catch {
        fail('worktrees-removal-e2e', `reclaim --offline --json produced unparseable output (exit ${reclaimRes.status}): ${reclaimRes.stdout || reclaimRes.stderr}`);
      }

      if (parsed) {
        const candidate = (parsed.candidates ?? []).find((c: any) => c.path === wt || String(c.path).endsWith('agent-fixture'));
        expect(candidate?.removed, 'worktrees-removal-e2e', `expected the fixture worktree removed, got ${JSON.stringify(candidate)}`);

        expect(!existsSync(wt), 'worktrees-removal-e2e', `expected ${wt} to be gone after reclaim, it still exists`);

        const remaining = (runGit(['worktree', 'list', '--porcelain'], fixture).stdout.match(/^worktree /gm) ?? []).length;
        expect(!(remaining !== 1), 'worktrees-removal-e2e', `expected only the main worktree registered after reclaim, got ${remaining}`);

        expect(existsSync(sentinel), 'worktrees-removal-e2e', "the junction target's sentinel file was deleted — removal followed the junction out of the worktree");

        expect((parsed.orphanDirs ?? []).some((p: string) => p.endsWith('orphan-fixture')), 'worktrees-removal-e2e', `expected orphanDirs to include orphan-fixture even with nothing registered there any more, got ${JSON.stringify(parsed.orphanDirs)}`);

        const advisoriesOk = process.platform === 'win32' ? (parsed.advisories ?? []).length > 0 : (parsed.advisories ?? []).length === 0;
        expect(advisoriesOk, 'worktrees-removal-e2e', `advisories: expected ${process.platform === 'win32' ? 'non-empty' : 'empty'} on ${process.platform}, got ${JSON.stringify(parsed.advisories)}`);

        // The root-cause evidence this ticket exists to produce: which route
        // actually recovered the fixture, on whichever OS this leg is.
        if (candidate) note(`worktrees-removal e2e (${process.platform}): fixture removed via ${candidate.removedBy}${candidate.gitError ? ` (git: ${candidate.gitError})` : ''}`);
      }

      // Purge: a real, but non-orphan, path is refused.
      const refusedRes = spawnSync(process.execPath, [scriptPath, 'purge', '--orphan', join(fixture, '.claude')], { cwd: fixture, env: fixtureEnv(), encoding: 'utf8' });
      expect(!(refusedRes.status !== 2 || !existsSync(join(fixture, '.claude'))), 'worktrees-removal-e2e', `purge on a non-orphan path: expected exit 2 and the path left intact, got exit ${refusedRes.status}, exists=${existsSync(join(fixture, '.claude'))}`);

      // Purge: the actual orphan is deleted.
      const purgeRes = spawnSync(process.execPath, [scriptPath, 'purge', '--orphan', orphanDir], { cwd: fixture, env: fixtureEnv(), encoding: 'utf8' });
      expect(!(purgeRes.status !== 0 || existsSync(orphanDir)), 'worktrees-removal-e2e', `purge on the actual orphan: expected exit 0 and the directory gone, got exit ${purgeRes.status}, exists=${existsSync(orphanDir)}`);
    } catch (e: any) {
      fail('worktrees-removal-e2e', `fixture setup or assertion threw: ${e.message}`);
    } finally {
      rmSync(fixture, { recursive: true, force: true, maxRetries: 3 });
      rmSync(storeDir, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  // --- Path-scoped reclaim ----------------------------------------------------------
  // guard: a forced reclaim reaching a worktree other than the one path it was scoped to.
  {
    const fixture = mkdtempSync(join(tmpdir(), 'port-worktrees-scope-'));
    const emptyConfigPath = join(fixture, 'empty.gitconfig');
    writeFileSync(emptyConfigPath, '');
    const repo = join(fixture, 'repo');
    mkdirSync(repo);

    const env = () => {
      const e = { ...process.env };
      delete e.GIT_DIR;
      delete e.GIT_WORK_TREE;
      delete e.GIT_INDEX_FILE;
      e.GIT_CONFIG_NOSYSTEM = '1';
      e.GIT_CONFIG_GLOBAL = emptyConfigPath;
      return e;
    };
    const runGit = (args: string[], cwd: string) => spawnSync('git', args, { cwd, env: env(), encoding: 'utf8' });
    const must = (res: ReturnType<typeof runGit>, step: string) => {
      if (res.status !== 0) throw new Error(`${step} failed: ${res.stderr || res.stdout}`);
    };
    const reclaim = (...args: string[]) => spawnSync(process.execPath, [scriptPath, 'reclaim', '--offline', '--json', ...args], { cwd: repo, env: env(), encoding: 'utf8' });

    try {
      must(runGit(['init', '-b', 'dev'], repo), 'git init');
      writeFileSync(join(repo, 'README.md'), 'fixture');
      must(runGit(['add', 'README.md'], repo), 'git add');
      must(runGit(['-c', 'user.name=Port Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-m', 'chore: fixture init'], repo), 'git commit');
      mkdirSync(join(repo, '.claude'), { recursive: true });
      writeFileSync(join(repo, '.claude', 'port.config.json'), JSON.stringify({ repo: 'example/fixture', branches: { integration: 'dev' } }));

      const clean = join(repo, '.claude', 'worktrees', 'scope-clean');
      const dirty = join(repo, '.claude', 'worktrees', 'scope-dirty');
      const locked = join(repo, '.claude', 'worktrees', 'scope-locked');
      for (const p of [clean, dirty, locked]) must(runGit(['worktree', 'add', '--detach', p, 'dev'], repo), 'git worktree add');
      writeFileSync(join(dirty, 'unsaved.txt'), 'keep me');
      must(runGit(['worktree', 'lock', locked], repo), 'git worktree lock');

      const unknown = reclaim('--path', join(repo, '.claude', 'worktrees', 'nowhere'), '--force-dirty');
      expect(unknown.status !== 0 && unknown.stderr.startsWith('FAIL  ') && existsSync(clean) && existsSync(join(dirty, 'unsaved.txt')), 'worktrees-removal-scope', `an unregistered --path: expected a nonzero FAIL exit and nothing removed, got exit ${unknown.status}: ${unknown.stderr}`);

      const scoped = reclaim('--path', clean, '--force-dirty');
      let parsed: any = null;
      try {
        parsed = JSON.parse(scoped.stdout);
      } catch {
        fail('worktrees-removal-scope', `reclaim --path produced unparseable output (exit ${scoped.status}): ${scoped.stdout || scoped.stderr}`);
      }
      if (parsed) {
        const byName = (name: string) => (parsed.candidates ?? []).find((c: any) => String(c.path).endsWith(name));
        expect(parsed.pathScope === true, 'worktrees-removal-scope', `expected the report to advertise pathScope, got ${JSON.stringify(parsed.pathScope)}`);
        expect(byName('scope-clean')?.removed === true && !existsSync(clean), 'worktrees-removal-scope', 'expected the scoped worktree removed');
        expect(byName('scope-dirty')?.removed === false && existsSync(join(dirty, 'unsaved.txt')), 'worktrees-removal-scope', '--path with --force-dirty reached a second, dirty worktree, or discarded its file');
        expect(byName('scope-locked')?.removed === false && byName('scope-locked')?.otherwiseRemovable === true, 'worktrees-removal-scope', `expected the locked finished worktree kept and otherwiseRemovable, got ${JSON.stringify(byName('scope-locked'))}`);
        expect(byName('scope-dirty')?.otherwiseRemovable === true, 'worktrees-removal-scope', 'expected the dirty finished worktree otherwiseRemovable');
      }
    } catch (e: any) {
      fail('worktrees-removal-scope', `fixture setup or assertion threw: ${e.message}`);
    } finally {
      runGit(['worktree', 'unlock', join(repo, '.claude', 'worktrees', 'scope-locked')], repo);
      rmSync(fixture, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  // --- Skill guard: worktree-clean no longer reverts to POSIX/PowerShell-only deletion ----
  // guard: the manual escape hatch reverting to a platform-specific recipe instead of the script's cross-platform `purge` mode.
  {
    const rel = 'plugins/port/skills/worktree-clean/SKILL.md';
    const text = readFileSync(join(root, rel), 'utf8');
    const forbidden = [/\brm -rf\b/, /\bpowershell\b/i, /\bcmd\s+\/\/c\b/, /\bdu -sh\b/];
    const hit = forbidden.find((re) => re.test(text));
    expect(!hit, 'worktree-clean-skill-guard', `${rel} still names ${hit} — the manual escape hatch must drive 'purge --orphan', never a POSIX/PowerShell-only recipe`);
    expect(text.includes('purge --orphan'), 'worktree-clean-skill-guard', `${rel} never names 'purge --orphan' — the script's own deletion route`);
  }

  note('worktrees-removal: pure cases, injected-failure orchestration, a real-git end-to-end fixture, and the worktree-clean skill guard');
}
