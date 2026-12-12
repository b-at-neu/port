import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root, relOf } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';
import { message } from '#lib/errors.ts';

// One-contract-per-directory rail for the three-way split under plugins/port/: templates/
// keeps only fill-in templates, tools/ only self-contained executables, data/ only canonical JSON.
export default async function ({ expect, fail, note, ok }: Reporter) {
  // --- templates/ holds only fill-in templates, both directions — a manifest forces a
  // decision about a new file's role instead of silently accepting it. ---
  {
    const dir = 'plugins/port/templates';
    const expected = new Set([
      'ENGINEERING.template.md',
      'DESIGN.template.md',
      'AUDITOR.template.md',
      'SCAFFOLDER.template.md',
      'permissions.base.json',
      'port.config.json',
      'approval-check.yml',
      'artifacts.yml',
    ]);
    const actual = new Set(readdirSync(join(root, dir)).filter((f) => statSync(join(root, dir, f)).isFile()));
    for (const f of actual) {
      expect(expected.has(f), 'layout-templates', `${dir}/${f} is not in this check's fill-in-template manifest — move it to plugins/port/tools/ (an executable) or plugins/port/data/ (canonical data), or extend the manifest if it genuinely is a fill-in template`);
    }
    for (const f of expected) {
      expect(actual.has(f), 'layout-templates', `${dir}/${f} is in this check's manifest but does not exist on disk`);
    }
  }

  // --- tools/ holds only self-contained .mjs — an adopting repository copies each alone, so
  // none may carry a relative import, enforced directory-wide. ---
  {
    const dir = 'plugins/port/tools';
    for (const f of readdirSync(join(root, dir))) {
      const abs = join(root, dir, f);
      if (!statSync(abs).isFile()) {
        fail('layout-tools', `${dir}/${f} is not a file — tools/ holds only self-contained executables`);
        continue;
      }
      if (!f.endsWith('.mjs')) {
        fail('layout-tools', `${dir}/${f} is not a .mjs file — tools/ holds only self-contained executables`);
        continue;
      }
      const text = readFileSync(abs, 'utf8');
      const relativeImport = /\bfrom\s+['"]\.\.?\//.exec(text);
      expect(!relativeImport, 'layout-tools', () => `${dir}/${f} has a relative import (${JSON.stringify(relativeImport![0])}) — every file an adopter copies alone must be self-contained`);
    }
  }

  // --- data/ holds only canonical JSON — a non-JSON file there would blur it into a second templates/. ---
  {
    const dir = 'plugins/port/data';
    for (const f of readdirSync(join(root, dir))) {
      expect(f.endsWith('.json'), 'layout-data', `${dir}/${f} is not JSON — data/ holds only canonical data`);
    }
  }

  // --- No stale path survives the move — a reference to one of the four moved files' old
  // templates/-relative location, in non-markdown files docs.ts's scan does not reach. ---
  {
    const banned = ['templates/artifacts.mjs', 'templates/worktrees.mjs', 'templates/budget.mjs', 'templates/labels.json'];
    const selfRel = 'scripts/checks/layout.ts';
    let files = null;
    try {
      files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
        .split('\0')
        .filter(Boolean);
    } catch (e) {
      note(`layout: 'git ls-files' unavailable (${message(e)}) — skipping the stale-path scan`);
    }
    if (files) {
      let scanned = 0;
      for (const f of files) {
        if (f === selfRel || f === 'pnpm-lock.yaml') continue;
        const abs = join(root, f);
        if (!existsSync(abs) || !statSync(abs).isFile()) continue;
        const text = readFileSync(abs, 'utf8');
        scanned++;
        for (const b of banned) {
          if (text.includes(b)) {
            fail('layout-stale-path', `${relOf(abs)}: still names '${b}', which moved to plugins/port/tools/ or plugins/port/data/ (#171)`);
          }
        }
      }
      note(`layout: ${scanned} tracked files scanned for stale templates/-relative paths`);
      ok();
    }
  }
}
