import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, readJson } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

export default async function ({ expect, fail, ok }: Reporter) {
  // --- Artifact validator's LABELS table matches labels.json: must agree on keys, names, and modules, both directions.
  {
    const { LABELS }: { LABELS: Record<string, any> } = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    const canonical = new Map<string, any>(readJson('plugins/port/data/labels.legacy.json').labels.map((l: any) => [l.key, l]));
    for (const [key, entry] of Object.entries(LABELS)) {
      const c = canonical.get(key);
      if (!c) {
        fail('artifacts-labels', `artifacts.mjs's LABELS has key '${key}', which is not in labels.json`);
      } else if (c.name !== entry.name || c.module !== entry.module) {
        fail(
          'artifacts-labels',
          `artifacts.mjs's LABELS.${key} is ${JSON.stringify(entry)}, but labels.json says ${JSON.stringify({ name: c.name, module: c.module })}`,
        );
      }
    }
    for (const key of canonical.keys()) {
      if (!(key in LABELS)) fail('artifacts-labels', `labels.json has key '${key}', missing from artifacts.mjs's LABELS`);
    }
    ok();
  }

  // --- The per-SHA review audit accepts a head at the cap and flags one over it. ---
  {
    const mod: any = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);

    const cap = mod.MAX_REVIEWS_PER_SHA;
    const within = mod.shaReviewViolations(['a', 'a', 'b']);
    expect(within.failures.length === 0 && within.repeats.length === 1, 'artifacts-sha-cap', `shaReviewViolations rejects a head at ${cap} reviews: ${JSON.stringify(within)}`);
    const over = mod.shaReviewViolations(['060fdd01', '060fdd01', '060fdd01', '060fdd01']);
    expect(over.failures.length === 1 && over.failures[0].count === 4, 'artifacts-sha-cap', `shaReviewViolations misses four reviews on one head: ${JSON.stringify(over)}`);
  }

  // --- Artifact registry claims every heading constant, both directions: a `*_HEADING`
  // export with no matching CHECKS entry is unreachable from `check`; two entries sharing one heading means one artifact carries two kind names. ---
  {
    const mod: any = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    const headingExports = Object.keys(mod).filter((k) => /_HEADING$/.test(k));
    const registryHeadings = Object.values<any>(mod.CHECKS).map((e) => e.heading).filter((h) => h != null);
    for (const name of headingExports) {
      const claimed = registryHeadings.filter((h) => h === mod[name]);
      if (claimed.length === 0) {
        fail('artifacts-registry', `${name} is exported but claimed by no CHECKS entry`);
      } else expect(!(claimed.length > 1), 'artifacts-registry', `${name} is claimed by ${claimed.length} CHECKS entries — one artifact must have exactly one kind name`);
    }
    for (const [kind, entry] of Object.entries<any>(mod.CHECKS)) {
      expect(!(entry.heading != null && !headingExports.some((name) => mod[name] === entry.heading)), 'artifacts-registry', `CHECKS.${kind}'s heading is not one of artifacts.mjs's own *_HEADING exports`);
      expect(!(typeof entry.run !== 'function'), 'artifacts-registry', `CHECKS.${kind}.run is not a function — an entry cannot be half-wired`);
    }
  }

  // --- Artifact validator's patterns accept a good example, reject a bad one. The commit
  // case uses the real historical failure: a paragraph with no '#N ' prefix. ---
  {
    const { COMMIT_SUBJECT, REVIEW_HEADING, OPERATOR_ONLY_STEP, CHECKS } =
      await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);

    const cases = [
      [
        'COMMIT_SUBJECT',
        COMMIT_SUBJECT,
        '#149 fix the thing',
        'The first commit on this branch has a malformed subject line: instead of the required format, its subject is an entire paragraph of explanatory text describing everything that changed across every file touched by this pull request in exhaustive detail',
      ],
      ['REVIEW_HEADING', REVIEW_HEADING, '## Code Review — Cycle 1 · approved', '## Code Audit — Cycle 1 · approved'],
      ['OPERATOR_ONLY_STEP', OPERATOR_ONLY_STEP, '- [ ] **operator-only** click the button', '- [ ] click the button'],
    ];
    for (const [name, re, good, bad] of cases) {
      if (!re.test(good)) fail('artifacts-patterns', `${name} rejects its own good example ${JSON.stringify(good)}`);
      else expect(!re.test(bad), 'artifacts-patterns', `${name} accepts its bad example ${JSON.stringify(bad)}`);
    }

    // withdrawn / rebase-required return { ok } from a closure, not a regex, so they're
    // exercised against canonical bodies (good), the same with only the SHA (bad: names no fact), and a renamed heading (bad: wrong line 1).
    const shaCases = [
      [
        'withdrawn',
        '## Approval withdrawn\n`ci/build` went **FAILURE** on `abc1234def` after approval. https://example.com/1',
        '## Approval withdrawn\nWent **FAILURE** on `abc1234def` after approval.',
        '## Approval revoked\n`ci/build` went **FAILURE** on `abc1234def` after approval.',
      ],
      [
        'rebase-required',
        '## Rebase required\nConflicts with `main` at `abc1234def` — GitHub can\'t build a merge ref, so no checks ran on this diff.',
        '## Rebase required\nConflicts with a branch at `abc1234def` — GitHub can\'t build a merge ref.',
        '## Rebase pending\nConflicts with `main` at `abc1234def` — GitHub can\'t build a merge ref.',
      ],
    ];
    for (const [kind, good, badFact, badHeading] of shaCases) {
      const run = CHECKS[kind].run;
      if (!run(good).ok) fail('artifacts-patterns', `${kind} rejects its own good example`);
      else if (run(badFact).ok) fail('artifacts-patterns', `${kind} accepts a body naming only a SHA`);
      else expect(!run(badHeading).ok, 'artifacts-patterns', `${kind} accepts a renamed heading`);
    }

    // The revise route's own artifact has no backtick-quoted fact beside the SHA (free-text
    // request), so it is exercised separately from shaCases above: one good body, three bad ones.
    {
      const good = '## Changes requested\nRequested by the operator on `abc1234` after approval:\n\nRename the --limit flag to --max.';
      const headingAndShaOnly = '## Changes requested\n`abc1234`';
      const renamedHeading = '## Changes needed\nRequested by the operator on `abc1234` after approval:\n\nRename the --limit flag to --max.';
      const noSha = '## Changes requested\nRequested by the operator, after approval:\n\nRename the --limit flag to --max.';
      const run = CHECKS['changes-requested'].run;
      if (!run(good).ok) fail('artifacts-patterns', 'changes-requested rejects its own good example');
      else if (run(headingAndShaOnly).ok) fail('artifacts-patterns', 'changes-requested accepts a body with only the heading and SHA, no request text');
      else if (run(renamedHeading).ok) fail('artifacts-patterns', 'changes-requested accepts a renamed heading');
      else expect(!run(noSha).ok, 'artifacts-patterns', 'changes-requested accepts a body with no SHA');
    }

    // The integration-red hold has a head line and per-check lines rather than a single backticked fact,
    // so it is exercised on its own: one good body and four bad ones.
    {
      const good = '## Integration red\nHead `abc1234` · `dev` is already red on these checks, so the failure isn\'t from this diff:\n- `test` — FAILURE on `def5678` · https://example.com/run/1\nAlso red here: `lint`';
      const noCheckLine = '## Integration red\nHead `abc1234` · `dev` is already red on these checks, so the failure isn\'t from this diff:\nAlso red here: `lint`';
      const noHead = '## Integration red\n`dev` is already red on these checks:\n- `test` — FAILURE on `def5678` · https://example.com/run/1';
      const shortHead = '## Integration red\nHead `abc12` · `dev` is already red on these checks:\n- `test` — FAILURE on `def5678` · https://example.com/run/1';
      const renamedHeading = '## Integration failing\nHead `abc1234` · `dev` is already red on these checks:\n- `test` — FAILURE on `def5678` · https://example.com/run/1';
      const run = CHECKS['integration-red'].run;
      if (!run(good).ok) fail('artifacts-patterns', 'integration-red rejects its own good example');
      else if (run(noCheckLine).ok) fail('artifacts-patterns', 'integration-red accepts a body with no red check line');
      else if (run(noHead).ok) fail('artifacts-patterns', 'integration-red accepts a body with no Head line');
      else if (run(shortHead).ok) fail('artifacts-patterns', 'integration-red accepts a head SHA under 7 characters');
      else expect(!run(renamedHeading).ok, 'artifacts-patterns', 'integration-red accepts a renamed heading');
    }

    // A tracker key is accepted wherever `#N` is, and `--issue` pins which key a subject and a `Closes` line must carry.
    {
      const commit = CHECKS.commit.run;
      const prBody = CHECKS['pr-body'].run;
      const trailer = 'Co-Authored-By: Claude <noreply@anthropic.com>';
      const body = (first: string) => `${first}\n\n## Summary\nx\n\n## Changes\nx\n\n## Testing plan\n- [ ] x\n\n## Automated checks\nx\n`;
      expect(commit(`ENG-12 fix the thing\n\n${trailer}`, { issue: 'ENG-12' }).ok, 'artifacts-keys', 'commit rejects an ENG-12 subject under --issue ENG-12');
      expect(commit(`eng-12 fix the thing\n\n${trailer}`, { issue: 'ENG-12' }).ok, 'artifacts-keys', 'commit rejects a lowercase eng-12 subject under --issue ENG-12');
      expect(commit(`#12 fix the thing\n\n${trailer}`, { issue: '12' }).ok, 'artifacts-keys', 'commit rejects a #12 subject under a bare --issue 12');
      expect(!commit(`ENG-13 fix the thing\n\n${trailer}`, { issue: 'ENG-12' }).ok, 'artifacts-keys', 'commit accepts an ENG-13 subject under --issue ENG-12');
      expect(!commit(`#12 fix the thing\n\n${trailer}`, { issue: 'ENG-12' }).ok, 'artifacts-keys', 'commit accepts a #12 subject under --issue ENG-12');
      expect(!commit(`ENG-12 fix the thing\n\n${trailer}`, { issue: 'not a key' }).ok, 'artifacts-keys', 'commit accepts a malformed --issue');
      expect(prBody(body('Closes ENG-12'), { issue: 'ENG-12' }).ok, 'artifacts-keys', 'pr-body rejects Closes ENG-12 under --issue ENG-12');
      expect(!prBody(body('Closes ENG-13'), { issue: 'ENG-12' }).ok, 'artifacts-keys', 'pr-body accepts Closes ENG-13 under --issue ENG-12');
      expect(!prBody(body('Closes #12'), { issue: 'ENG-12' }).ok, 'artifacts-keys', 'pr-body accepts Closes #12 under --issue ENG-12');
      expect(!prBody(body('Closes 12')).ok, 'artifacts-keys', 'pr-body accepts a Closes line with no key form');
    }

    // pin: `CHANGES_REQUESTED_HEADING` ↔ its literal rendering in
    // revise-agent.md, review-agent.md, SKILL.md, and FORMATS.md.
    {
      const { CHANGES_REQUESTED_HEADING } = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
      for (const rel of [
        'plugins/port/agents/revise-agent.md',
        'plugins/port/agents/review-agent.md',
        'plugins/port/skills/pipeline/SKILL.md',
        'plugins/port/docs/FORMATS.md',
      ]) {
        expect(readFileSync(join(root, rel), 'utf8').includes(CHANGES_REQUESTED_HEADING), 'artifacts-patterns', `${rel} never names the literal '${CHANGES_REQUESTED_HEADING}'`);
      }
    }
  }

  // --- Review validator's check-only marker: accepted on `needs revision`, rejected on any other verdict or when malformed. ---
  {
    const { CHECKS } = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    const review = (verdict: string, marker: string | null) =>
      JSON.stringify({ event: 'COMMENT', body: `## Code Review — Cycle 2 · ${verdict}\n${marker === null ? '1 Critical' : `1 Critical\n${marker}`}`, comments: [] });
    const run = CHECKS.review.run;
    const marker = 'Blocked only by checks: `test`, `lint`';
    expect(run(review('needs revision', marker)).ok, 'artifacts-review-marker', 'review rejects a valid check-only marker under needs revision');
    expect(run(review('needs revision', null)).ok, 'artifacts-review-marker', 'review rejects a body with no marker');
    expect(!run(review('approved', marker)).ok, 'artifacts-review-marker', 'review accepts the check-only marker under approved');
    expect(!run(review('blocked — checks pending', marker)).ok, 'artifacts-review-marker', 'review accepts the check-only marker under blocked — checks pending');
    expect(!run(review('needs revision', 'Blocked only by checks: test')).ok, 'artifacts-review-marker', 'review accepts a marker whose names are not backtick-quoted');
    expect(!run(review('needs revision', 'Blocked only by checks:')).ok, 'artifacts-review-marker', 'review accepts a marker naming no check');

    const strict = { strict: true };
    const codeLine = 'Blocked by code findings.';
    expect(!run(review('needs revision', null), strict).ok, 'artifacts-review-marker', 'strict review accepts a needs revision body with no basis line');
    expect(!run(review('needs revision', ''), strict).ok, 'artifacts-review-marker', 'strict review accepts a blank line 3');
    expect(run(review('needs revision', codeLine), strict).ok, 'artifacts-review-marker', 'strict review rejects the code-findings line');
    expect(run(review('needs revision', marker), strict).ok, 'artifacts-review-marker', 'strict review rejects a valid marker');
    expect(!run(review('approved', codeLine)).ok, 'artifacts-review-marker', 'review accepts the code-findings line under approved');
    expect(run(review('approved', null), strict).ok, 'artifacts-review-marker', 'strict review rejects an approved body with no basis line');
    const noCritical = JSON.stringify({ event: 'COMMENT', body: `## Code Review — Cycle 2 · needs revision\n2 Medium\n${marker}`, comments: [] });
    expect(!run(noCritical, strict).ok, 'artifacts-review-marker', 'strict review accepts a marker with no Critical in the counts line');
    expect(run(noCritical).ok, 'artifacts-review-marker', 'non-strict review rejects a marker with no Critical in the counts line');
    expect(CHECKS.revision === undefined, 'artifacts-review-marker', "artifacts.mjs still registers the retired 'revision' check kind");
  }

  // --- Screenshots: the pr-body section rules and the publisher's pure helpers accept a good case and reject each bad one. ---
  {
    const { CHECKS, manifestViolation, screenshotUrl, renderScreenshots } =
      await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    const head = 'Closes #1\n\n## Summary\n- s\n\n## Changes\n- c\n\n## Testing plan\n- [ ] t\n\n';
    const tail = '\n## Automated checks\n- ok\n';
    const body = (shots: string | null) => head + (shots === null ? '' : `## Screenshots\n${shots}\n`) + tail;
    const prBody = CHECKS['pr-body'].run;
    const image = '**Sidebar — light**\n\n![Sidebar — light](https://github.com/o/r/blob/abc1234/issue-1/x.png?raw=true)\n';
    const good: [string, string | null][] = [
      ['an absent section', null],
      ['an image with alt', image],
      ['the no-change sentinel', 'No UI-visible change.'],
      ['the not-captured sentinel', 'Not captured — this repository configures no screenshot command.'],
      ['images with a refresh note', `${image}\nNot refreshed after abc1234 — capture failed`],
    ];
    for (const [name, shots] of good) expect(prBody(body(shots)).ok, 'artifacts-screenshots', `pr-body rejects ${name}`);
    const bad: [string, string][] = [
      ['an empty section', ''],
      ['an image with an empty alt', '![](https://github.com/o/r/blob/abc1234/x.png?raw=true)'],
      ['prose with no image', 'It looks fine.'],
      ['a sentinel beside prose', 'No UI-visible change.\nIt looks fine.'],
      ['a non-https image', '![x](http://example.com/x.png)'],
    ];
    for (const [name, shots] of bad) expect(!prBody(body(shots)).ok, 'artifacts-screenshots', `pr-body accepts ${name}`);

    const exists = (rel: string) => rel !== 'missing.png';
    const entry = (file: string, label = 'Sidebar — light') => ({ file, label });
    const many = Array.from({ length: 13 }, (_, i) => entry(`out/${i}.png`));
    expect(manifestViolation([entry('out/a.png'), entry('out/b.png', 'Sidebar — dark')], exists) === null, 'artifacts-screenshots', 'manifestViolation rejects a good manifest');
    const badManifests: [string, unknown][] = [
      ['an empty array', []],
      ['13 entries', many],
      ['a non-png', [entry('out/a.jpg')]],
      ['a .. escape', [entry('../a.png')]],
      ['an absolute path', [entry('/etc/a.png')]],
      ['a missing file', [entry('missing.png')]],
      ['a label with ]', [entry('out/a.png', 'a ] b')]],
      ['a blank label', [entry('out/a.png', '  ')]],
      ['a duplicate basename', [entry('one/a.png'), entry('two/a.png', 'other')]],
      ['a non-array', { file: 'a.png' }],
    ];
    for (const [name, m] of badManifests) expect(manifestViolation(m, exists) !== null, 'artifacts-screenshots', `manifestViolation accepts ${name}`);

    expect(screenshotUrl('o/r', 'abc1234', 'issue-1/ab/a b.png') === 'https://github.com/o/r/blob/abc1234/issue-1/ab/a%20b.png?raw=true', 'artifacts-screenshots', 'screenshotUrl does not encode a space per path segment');
    const rendered = renderScreenshots([entry('a.png', 'One'), entry('b.png', 'Two')], ['https://x/1', 'https://x/2']);
    expect(rendered.indexOf('![One](https://x/1)') !== -1 && rendered.indexOf('![One](https://x/1)') < rendered.indexOf('![Two](https://x/2)'), 'artifacts-screenshots', 'renderScreenshots loses manifest order');
    expect(rendered.startsWith('**One**\n\n![One]'), 'artifacts-screenshots', 'renderScreenshots does not put the bold label, a blank line, then the image');
  }

  // --- Screenshots --key: the scope slug rule, both publish layouts, and the one-of --issue/--key rule. ---
  {
    const { SCOPE_KEY, publishPaths } = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    expect(SCOPE_KEY.test('notifications-panel'), 'artifacts-scope-key', 'SCOPE_KEY rejects notifications-panel');
    for (const bad of ['Notif', 'a--b', '-a', 'a/b', '']) {
      expect(!SCOPE_KEY.test(bad), 'artifacts-scope-key', `SCOPE_KEY accepts ${JSON.stringify(bad)}`);
    }
    const manifest = [{ file: 'out/a b.png', label: 'One' }, { file: 'x\\y.png', label: 'Two' }];
    const keyed = publishPaths(manifest, { key: 'my-feature' });
    expect(keyed[0] === 'scope/my-feature/a b.png' && keyed[1] === 'scope/my-feature/y.png', 'artifacts-scope-key', `publishPaths in key mode gave ${JSON.stringify(keyed)}`);
    const issued = publishPaths(manifest, { issue: '7', head7: 'abc1234' });
    expect(issued[0] === 'issue-7/abc1234/a b.png', 'artifacts-scope-key', `publishPaths in issue mode gave ${JSON.stringify(issued)}`);

    const cli = (...args: string[]) => spawnSync(process.execPath, [join(root, 'plugins/port/tools/artifacts.mjs'), 'screenshots', 'm.json', ...args], { encoding: 'utf8' });
    const both = cli('--issue', '1', '--key', 'a', '--out', 'o.md');
    expect(both.status === 1 && /exactly one/.test(both.stderr), 'artifacts-scope-key', `screenshots accepted both --issue and --key: ${both.status} ${both.stderr}`);
    const neither = cli('--out', 'o.md');
    expect(neither.status === 1 && /exactly one/.test(neither.stderr), 'artifacts-scope-key', `screenshots accepted neither --issue nor --key: ${neither.status} ${neither.stderr}`);
    const badKey = cli('--key', 'Bad Key', '--out', 'o.md');
    expect(badKey.status === 1 && /kebab-case/.test(badKey.stderr), 'artifacts-scope-key', `screenshots accepted a non-kebab --key: ${badKey.status} ${badKey.stderr}`);
  }

  // --- stageViolation: pair-wise pull-request stage legality. Legal: at most one stage
  // label, beside at most one refresh label — the sanctioned co-presence. A failing case's message must name the labels actually offending, not just a count. ---
  {
    const { stageViolation } = await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    const legal = [
      [['ready for review'], ['refresh branch']],
      [['approved'], ['refreshing']],
      [['approved'], []],
      [[], []],
    ];
    for (const [stages, refresh] of legal) {
      expect(!(stageViolation(stages, refresh) != null), 'artifacts-stage-legality', `stageViolation(${JSON.stringify(stages)}, ${JSON.stringify(refresh)}) reported a violation for a legal state`);
    }
    const violating = [
      { stages: ['ready for review', 'needs human'], refresh: ['refresh branch'], offending: ['ready for review', 'needs human'] },
      { stages: ['approved'], refresh: ['refresh branch', 'refreshing'], offending: ['refresh branch', 'refreshing'] },
    ];
    for (const { stages, refresh, offending } of violating) {
      const msg = stageViolation(stages, refresh);
      if (msg == null) {
        fail('artifacts-stage-legality', `stageViolation(${JSON.stringify(stages)}, ${JSON.stringify(refresh)}) reported no violation for an illegal state`);
      } else expect(offending.every((name) => msg.includes(name)), 'artifacts-stage-legality', `stageViolation's message ${JSON.stringify(msg)} does not name every offending label in ${JSON.stringify(offending)}`);
    }
  }

  // pin: `artifacts.mjs`'s `ISSUE_STAGE_KEYS` ↔ `data/labels.json`'s non-marker `issue`-surface keys, both directions
  // pin: `artifacts.mjs`'s `PR_STAGE_KEYS` ∪ `PR_REFRESH_KEYS` ↔ `data/labels.json`'s non-marker `pr`-surface keys, both directions
  {
    const { ISSUE_STAGE_KEYS, PR_STAGE_KEYS, PR_REFRESH_KEYS, stageViolation } =
      await import(pathToFileURL(join(root, 'plugins/port/tools/artifacts.mjs')).href);
    // `artifacts.mjs` stays on the legacy vocabulary, so its stage keys are pinned to the legacy file's roles.
    const LABEL_ROLES: Record<string, string> = Object.fromEntries(
      readJson('plugins/port/data/labels.legacy.json').labels.map((l: any) => [l.key, l.role]),
    );
    const LABEL_SURFACE: Record<string, string> = {
      ready: 'issue', planChangesRequested: 'issue', planApproved: 'issue', planning: 'issue', inProgress: 'issue',
      planReview: 'issue', blocked: 'issue', prOpened: 'issue', readyForReview: 'pr', needsRevision: 'pr',
      refreshBranch: 'pr', reviewing: 'pr', revising: 'pr', refreshing: 'pr', needsHuman: 'pr', approved: 'pr',
      marker: 'both', autoPlan: 'issue',
    };

    const issueKeys = new Set(
      Object.keys(LABEL_ROLES).filter((k) => LABEL_ROLES[k] !== 'marker' && LABEL_SURFACE[k] === 'issue'),
    );
    for (const key of ISSUE_STAGE_KEYS) {
      expect(issueKeys.has(key), 'artifacts-stage-keys', `artifacts.mjs's ISSUE_STAGE_KEYS names '${key}', which labels.json does not mark as a non-marker issue-surface key`);
    }
    for (const key of issueKeys) {
      expect(ISSUE_STAGE_KEYS.includes(key), 'artifacts-stage-keys', `labels.json marks '${key}' as a non-marker issue-surface key, which artifacts.mjs's ISSUE_STAGE_KEYS omits`);
    }

    const prKeys = new Set(
      Object.keys(LABEL_ROLES).filter((k) => LABEL_ROLES[k] !== 'marker' && LABEL_SURFACE[k] === 'pr'),
    );
    const prUnion = new Set([...PR_STAGE_KEYS, ...PR_REFRESH_KEYS]);
    for (const key of prUnion) {
      expect(prKeys.has(key), 'artifacts-stage-keys', `artifacts.mjs's PR_STAGE_KEYS/PR_REFRESH_KEYS names '${key}', which labels.json does not mark as a non-marker pr-surface key`);
    }
    for (const key of prKeys) {
      expect(prUnion.has(key), 'artifacts-stage-keys', `labels.json marks '${key}' as a non-marker pr-surface key, which artifacts.mjs's PR_STAGE_KEYS/PR_REFRESH_KEYS omits`);
    }

    const issueLabel = (key: string) => readJson('plugins/port/data/labels.legacy.json').labels.find((l: any) => l.key === key)?.name;
    const flagged = stageViolation([issueLabel('planApproved'), issueLabel('prOpened')], []);
    expect(!(flagged == null || !flagged.includes(issueLabel('planApproved')) || !flagged.includes(issueLabel('prOpened'))), 'artifacts-stage-keys', `stageViolation(['plan approved', 'pr opened'], []) must name both offending labels — got ${JSON.stringify(flagged)}`);
    const legal = stageViolation([issueLabel('prOpened')], []);
    expect(!(legal != null), 'artifacts-stage-keys', `stageViolation(['pr opened'], []) reported a violation for a legal single issue-stage label`);
  }

  // --- Artifact workflow's trigger widened, narrowing moved to the step. Read off the
  // template only — "Workflow copies stay rendered" already pins the live copy to it. ---
  {
    const rel = 'plugins/port/templates/artifacts.yml';
    const text = readFileSync(join(root, rel), 'utf8');

    const typesLine = /^\s*types:\s*\[([^\]]*)\]/m.exec(text);
    const types = typesLine ? typesLine[1].split(',').map((t) => t.trim()) : [];
    for (const t of ['labeled', 'opened', 'synchronize']) {
      expect(types.includes(t), 'artifacts-trigger', `${rel}'s pull_request 'types:' is missing '${t}'`);
    }

    const ifLines = [...text.matchAll(/^( *)if:/gm)];
    // `runs-on:` sits at job-attribute indentation; the threshold `if:` must sit deeper, a step field.
    const jobAttrIndent = /^( *)runs-on:/m.exec(text)?.[1]?.length;
    if (ifLines.length === 0 || jobAttrIndent == null) {
      fail('artifacts-trigger', `${rel} must carry at least one 'if:' key and a 'runs-on:' job field`);
    } else {
      for (const m of ifLines) {
        expect(!(m[1].length <= jobAttrIndent), 'artifacts-trigger', `${rel}'s 'if:' sits at job indentation — it must be a step condition, or a 'labeled' event with no matching label leaves the whole job, and any required check on it, unreported`);
      }
    }

    const retired = 'NEVER register this as a required status check';
    for (const p of [rel, 'docs/TESTING.md']) {
      expect(!readFileSync(join(root, p), 'utf8').includes(retired), 'artifacts-trigger', `${p} still carries the retired '${retired}' warning`);
    }
  }
}
