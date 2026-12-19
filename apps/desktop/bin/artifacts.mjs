#!/usr/bin/env node
// The pipeline's artifact contract, self-contained. `check <kind> <file>` validates offline;
// `audit` is a gh-driven pass over pull requests — NEVER add this to commands.checks.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

// --- Label vocabulary --------------------------------------------------------
// Mirrors data/labels.legacy.json (key, default name, module); layer 1 asserts the two agree.
export const LABELS = {
  marker: { name: 'claude', module: 'core' },
  autoPlan: { name: 'auto plan', module: 'core' },
  ready: { name: 'ready', module: 'core' },
  planChangesRequested: { name: 'plan changes requested', module: 'core' },
  planApproved: { name: 'plan approved', module: 'core' },
  readyForReview: { name: 'ready for review', module: 'core' },
  needsRevision: { name: 'needs revision', module: 'core' },
  refreshBranch: { name: 'refresh branch', module: 'core' },
  planning: { name: 'planning', module: 'core' },
  inProgress: { name: 'in progress', module: 'core' },
  reviewing: { name: 'reviewing', module: 'core' },
  revising: { name: 'revising', module: 'core' },
  refreshing: { name: 'refreshing', module: 'core' },
  planReview: { name: 'plan review', module: 'core' },
  blocked: { name: 'blocked', module: 'core' },
  needsHuman: { name: 'needs human', module: 'core' },
  prOpened: { name: 'pr opened', module: 'core' },
  approved: { name: 'approved', module: 'core' },
};

// --- Format contracts --------------------------------------------------------
export const BODY_HEADINGS = ['## Summary', '## Changes', '## Testing plan', '## Automated checks'];
export const REVIEW_PREFIX = '## Code Review';
// The original review plus one repeat; the tick's dispatch gate pins the same number.
export const MAX_REVIEWS_PER_SHA = 2;

/** Counts reviews per commit oid: `failures` are heads past the cap, `repeats` heads at 2..cap. */
export function shaReviewViolations(oids) {
  const byOid = new Map();
  for (const oid of oids) byOid.set(oid, (byOid.get(oid) ?? 0) + 1);
  const failures = [];
  const repeats = [];
  for (const [oid, count] of byOid) {
    if (count > MAX_REVIEWS_PER_SHA) failures.push({ oid, count });
    else if (count > 1) repeats.push({ oid, count });
  }
  return { failures, repeats };
}
const CHECK_ONLY_PREFIX = 'Blocked only by checks:';
const CODE_FINDINGS_LINE = 'Blocked by code findings.';
const CHECK_ONLY_LINE = /^Blocked only by checks: `[^`]+`(, `[^`]+`)*$/;
// Third verdict: posted when the head commit's checks never concluded within the bounded wait.
export const REVIEW_HEADING = /^## Code Review — Cycle (\d+) · (approved|needs revision|blocked — checks pending)$/;
export const APPROVAL_WITHDRAWN_HEADING = '## Approval withdrawn';
export const REBASE_REQUIRED_HEADING = '## Rebase required';
export const CHANGES_REQUESTED_HEADING = '## Changes requested';
export const INTEGRATION_RED_HEADING = '## Integration red';
export const SHA_RE = /\b[0-9a-f]{7,40}\b/;
// A ticket key: `#N` on GitHub, `PREFIX-N` on a tracker with its own team key.
const KEY_SOURCE = '#\\d+|[A-Za-z][A-Za-z0-9]*-\\d+';
export const COMMIT_SUBJECT = new RegExp(`^(?:${KEY_SOURCE}) [a-z]`);
const CLOSES_LINE = new RegExp(`^Closes (${KEY_SOURCE})$`);

/** `N`, `#N` or `PREFIX-N` as the key a subject or `Closes` line carries; `null` for anything else. */
export function normalizeIssue(issue) {
  const m = /^(?:#?(\d+)|([A-Za-z][A-Za-z0-9]*-\d+))$/.exec(String(issue).trim());
  if (!m) return null;
  return m[1] !== undefined ? `#${m[1]}` : m[2];
}
const sameKey = (a, b) => a.toLowerCase() === b.toLowerCase();
export const SCRATCH_PATHS = /^(\.temp|\.agents)\//;
// A verification step only the operator can run — a checkbox item opening with the bolded
// prefix. Never a bare substring search: a plan merely discussing the prefix is not marked.
export const OPERATOR_ONLY_STEP = /^\s*[-*]\s*\[[ xX]\]\s*\*\*operator-only\*\*/;
// The session-required marker's canonical rendering, anchored at line start. Detection is
// slot-plus-form, never a substring search — see PIPELINE.md → "Detection".
const SESSION_MARKER = /^>\s*\*\*SESSION REQUIRED:\*\*\s+\S/;

/** Pull request stage labels; legality is pair-wise, checked by
 *  `stageViolation` below, not by this list alone. */
export const PR_STAGE_KEYS = ['readyForReview', 'reviewing', 'needsRevision', 'revising', 'approved', 'needsHuman'];
/** The refresh pair — sanctioned beside a stage label, never twice over. */
export const PR_REFRESH_KEYS = ['refreshBranch', 'refreshing'];
/** Issue-side stage labels, the counterpart to `PR_STAGE_KEYS`. No refresh pair on this
 *  surface: the refresh labels only ever apply to a pull request. */
export const ISSUE_STAGE_KEYS = ['ready', 'planChangesRequested', 'planApproved', 'planning', 'inProgress', 'planReview', 'blocked', 'prOpened'];
const IN_FLIGHT_KEYS = ['planning', 'inProgress', 'reviewing', 'revising', 'refreshing'];
const TRIGGER_KEYS = ['ready', 'planChangesRequested', 'planApproved', 'readyForReview', 'needsRevision', 'refreshBranch'];

/** Pair-wise stage legality: at most one stage label, beside at most one refresh label.
 *  `null` means legal; both arguments are already-resolved label names. */
export function stageViolation(stages, refresh) {
  if (stages.length > 1) return `carries ${stages.length} stage labels at once: ${stages.join(', ')}`;
  if (refresh.length > 1) return `carries both refresh labels at once: ${refresh.join(', ')}`;
  return null;
}

// --- Small text helpers, shared by `check` and `audit` -----------------------
const lines = (text) => (text ?? '').replace(/\r\n/g, '\n').split('\n');
const has = (ls, heading) => ls.some((l) => l.trim() === heading);
/** The lines under `heading`, up to the next `## `. */
const section = (ls, heading) => {
  const start = ls.findIndex((l) => l.trim() === heading);
  if (start === -1) return null;
  const rest = ls.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return end === -1 ? rest : rest.slice(0, end);
};
const firstNonEmptyIndex = (ls) => ls.findIndex((l) => l.trim() !== '');

/** One clear line, no stack trace — nothing here is a failure mode a trace helps with. */
const die = (msg) => {
  console.error(`FAIL  ${msg}`);
  process.exit(1);
};

// --- check <kind> <file> --- Every rule below is the same one `audit` uses further down.
// Each returns `{ ok: true }` or `{ ok: false, detail, expected }`.
const ok = () => ({ ok: true });
const fail = (detail, expected) => ({ ok: false, detail, expected });

/** Every failing assertion, not just the first — `audit` reports each one independently,
 *  while `checkCommit` below surfaces only the first, since `check` reports one FAIL line. */
function commitViolations(text, { issue } = {}) {
  const violations = [];
  const ls = lines(text);
  const subject = ls[0] ?? '';
  if (!COMMIT_SUBJECT.test(subject)) {
    violations.push(fail(
      `subject must match '<key> <imperative lowercase summary>' (a '#N' or 'PREFIX-N' key), got ${JSON.stringify(subject)}`,
      "'<key> <imperative lowercase summary>'",
    ));
  }
  if (subject.length >= 80) {
    violations.push(fail(`subject is ${subject.length} characters, must be under 80`, 'a subject under 80 characters'));
  }
  if (subject.endsWith('.')) {
    violations.push(fail('subject must not end with a period', 'a subject with no trailing period'));
  }
  if (issue != null) {
    const key = normalizeIssue(issue);
    if (key === null) {
      violations.push(fail(`--issue must be N, #N or PREFIX-N, got ${JSON.stringify(issue)}`, 'a ticket key'));
    } else if (!sameKey(subject.split(' ')[0], key)) {
      violations.push(fail(`subject's ticket key must be ${key}, got ${JSON.stringify(subject)}`, `a subject starting '${key} '`));
    }
  }
  if (ls.length > 1 && ls[1].trim() !== '') {
    violations.push(fail('line 2 must be blank when a body follows the subject', 'a blank line 2'));
  }
  if (!/^Co-Authored-By:/im.test(text)) {
    violations.push(fail("message carries no 'Co-Authored-By:' trailer", "a 'Co-Authored-By: <name> <email>' trailer"));
  }
  return violations;
}

function checkCommit(text, opts = {}) {
  const violations = commitViolations(text, opts);
  return violations.length === 0 ? ok() : violations[0];
}

function checkPrBody(text, { issue } = {}) {
  const ls = lines(text);
  const first = (ls[0] ?? '').trim();
  const m = CLOSES_LINE.exec(first);
  if (!m) return fail(`first line must be 'Closes <key>' (a '#N' or 'PREFIX-N' key), got ${JSON.stringify(first)}`, "'Closes <key>'");
  if (issue != null) {
    const key = normalizeIssue(issue);
    if (key === null) return fail(`--issue must be N, #N or PREFIX-N, got ${JSON.stringify(issue)}`, 'a ticket key');
    if (!sameKey(m[1], key)) return fail(`first line closes ${m[1]}, expected ${key}`, `'Closes ${key}'`);
  }
  for (const h of BODY_HEADINGS) {
    if (!has(ls, h)) return fail(`missing '${h}'`, `a '${h}' section`);
  }
  const plan = section(ls, '## Testing plan');
  if (!plan || !plan.some((l) => /^\s*[-*]\s*\[[ xX]\]/.test(l))) {
    return fail(
      "'## Testing plan' holds no '- [ ]' items — it must be a checklist a human runs",
      "at least one '- [ ] ...' item under '## Testing plan'",
    );
  }
  const shots = section(ls, SCREENSHOTS_HEADING);
  return shots ? checkScreenshotsSection(shots) : ok();
}

const SCREENSHOTS_HEADING = '## Screenshots';
const SCREENSHOT_SENTINEL = /^(?:No UI-visible change\.|Not captured — \S.*)$/;
const SCREENSHOT_IMAGE = /!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g;

/** A sentinel line alone, or at least one image with a non-empty alt and nothing imageless. */
function checkScreenshotsSection(body) {
  const nonEmpty = body.map((l) => l.trim()).filter((l) => l !== '');
  const expected = "one sentinel line ('No UI-visible change.' or 'Not captured — <reason>') or at least one '![label](https://…)' image";
  if (nonEmpty.length === 0) return fail(`'${SCREENSHOTS_HEADING}' is empty`, expected);
  if (nonEmpty.length === 1 && SCREENSHOT_SENTINEL.test(nonEmpty[0])) return ok();
  const images = [...nonEmpty.join('\n').matchAll(SCREENSHOT_IMAGE)];
  if (images.length === 0) return fail(`'${SCREENSHOTS_HEADING}' holds neither a sentinel line nor an image`, expected);
  if (images.some((m) => m[1].trim() === '')) return fail(`'${SCREENSHOTS_HEADING}' has an image with an empty alt`, 'every image carries its flow or state as alt text');
  return ok();
}

function checkReview(text, { cycle, strict } = {}) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (e) {
    return fail(`does not parse as JSON: ${e.message}`, 'a JSON object with event, body, comments');
  }
  if (!['COMMENT', 'APPROVE', 'REQUEST_CHANGES'].includes(payload.event)) {
    return fail(`'event' must be COMMENT, APPROVE, or REQUEST_CHANGES, got ${JSON.stringify(payload.event)}`, "event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'");
  }
  const bodyLines = lines(payload.body ?? '');
  const first = (bodyLines[0] ?? '').trim();
  const m = REVIEW_HEADING.exec(first);
  if (!m) {
    return fail(
      `body line 1 must be '${REVIEW_PREFIX} — Cycle <n> · <approved|needs revision|blocked — checks pending>', got ${JSON.stringify(first)}`,
      `'${REVIEW_PREFIX} — Cycle <n> · <approved|needs revision|blocked — checks pending>'`,
    );
  }
  if (cycle != null && Number(m[1]) !== Number(cycle)) {
    return fail(`heading is cycle ${m[1]}, expected ${cycle}`, `'${REVIEW_PREFIX} — Cycle ${cycle} · ...'`);
  }
  if ((bodyLines[1] ?? '').trim() === '') {
    return fail('body line 2 must be a non-empty counts line', 'a non-empty counts line directly under the heading');
  }
  const marker = (bodyLines[2] ?? '').trim();
  const needsRevision = m[2] === 'needs revision';
  if (marker.startsWith(CHECK_ONLY_PREFIX)) {
    if (!CHECK_ONLY_LINE.test(marker)) {
      return fail(`body line 3 is a malformed check-only marker, got ${JSON.stringify(marker)}`, "'Blocked only by checks: `<name>`[, `<name>`…]'");
    }
    if (!needsRevision) {
      return fail(`the check-only marker is only valid under 'needs revision', got '${m[2]}'`, "no 'Blocked only by checks:' line under any other verdict");
    }
    if (strict && !/Critical/.test(bodyLines[1])) {
      return fail('the check-only marker needs a Critical in the counts line, since a red blocking check is always Critical', 'a counts line naming at least one Critical');
    }
  } else if (marker === CODE_FINDINGS_LINE) {
    if (!needsRevision) {
      return fail(`'${CODE_FINDINGS_LINE}' is only valid under 'needs revision', got '${m[2]}'`, `no '${CODE_FINDINGS_LINE}' line under any other verdict`);
    }
  } else if (strict && needsRevision) {
    return fail(
      `body line 3 must state the basis of 'needs revision', got ${JSON.stringify(marker)}`,
      `line 3 directly under the counts line: 'Blocked only by checks: \`<name>\`[, \`<name>\`…]' or '${CODE_FINDINGS_LINE}'`,
    );
  }
  for (const c of payload.comments ?? []) {
    if (typeof c.path !== 'string' || c.path === '') {
      return fail('every comment needs a non-empty string path', '{ path, line, side, body }');
    }
    if (!Number.isInteger(c.line)) {
      return fail(`comment on '${c.path}' needs an integer 'line'`, 'an integer line');
    }
    if (c.side !== 'LEFT' && c.side !== 'RIGHT') {
      return fail(`comment on '${c.path}' needs side 'LEFT' or 'RIGHT', got ${JSON.stringify(c.side)}`, "side: 'LEFT' | 'RIGHT'");
    }
    if (typeof c.body !== 'string' || c.body === '') {
      return fail(`comment on '${c.path}' needs a non-empty body`, 'a non-empty body string');
    }
  }
  return ok();
}

/** Shared by `withdrawn` and `rebase-required`: heading on line 1, a 7-40 character hex SHA
 *  below it, and a backtick-quoted fact beside the SHA (`missingNoun` names it). */
function checkShaAnnotated(heading, missingNoun) {
  return (text) => {
    const ls = lines(text);
    const first = (ls[0] ?? '').trim();
    if (first !== heading) {
      return fail(`line 1 must be exactly '${heading}', got ${JSON.stringify(first)}`, `'${heading}'`);
    }
    const rest = ls.slice(1).join('\n');
    if (!SHA_RE.test(rest)) {
      return fail(`'${heading}' carries no 7-40 character hex SHA`, `'${heading}' followed by a 7-40 character hex SHA`);
    }
    const FULL_SHA = /^[0-9a-f]{7,40}$/;
    const backticked = [...rest.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (!backticked.some((b) => !FULL_SHA.test(b))) {
      return fail(`'${heading}' names no ${missingNoun} — only a SHA`, `a backtick-quoted ${missingNoun} alongside the SHA`);
    }
    return ok();
  };
}

/** `## Changes requested` — the cockpit's `revise #N` comment. Three checks: heading on line
 *  1, a hex SHA below it, and at least one non-empty line that is not the SHA itself. */
function checkChangesRequested(text) {
  const ls = lines(text);
  const first = (ls[0] ?? '').trim();
  if (first !== CHANGES_REQUESTED_HEADING) {
    return fail(`line 1 must be exactly '${CHANGES_REQUESTED_HEADING}', got ${JSON.stringify(first)}`, `'${CHANGES_REQUESTED_HEADING}'`);
  }
  const rest = ls.slice(1);
  const restText = rest.join('\n');
  const shaMatch = SHA_RE.exec(restText);
  if (!shaMatch) {
    return fail(`'${CHANGES_REQUESTED_HEADING}' carries no 7-40 character hex SHA`, `'${CHANGES_REQUESTED_HEADING}' followed by a 7-40 character hex SHA`);
  }
  const sha = shaMatch[0];
  const hasRequestText = rest.some((l) => l.trim() !== '' && !l.includes(sha));
  if (!hasRequestText) {
    return fail(`'${CHANGES_REQUESTED_HEADING}' carries only the SHA — no request text`, "a non-empty line besides the SHA (the operator's request, verbatim)");
  }
  return ok();
}

/** `## Integration red` — review-agent's no-verdict hold. Heading on line 1, a `Head `<sha>`` line
 *  on line 2, then at least one ``- `<check>` — <conclusion> on `<sha>` · <url>`` line. */
function checkIntegrationRed(text) {
  const ls = lines(text);
  const first = (ls[0] ?? '').trim();
  if (first !== INTEGRATION_RED_HEADING) {
    return fail(`line 1 must be exactly '${INTEGRATION_RED_HEADING}', got ${JSON.stringify(first)}`, `'${INTEGRATION_RED_HEADING}'`);
  }
  const second = (ls[1] ?? '').trim();
  if (!/^Head `[0-9a-f]{7,40}` ·/.test(second)) {
    return fail(`line 2 must open 'Head \`<sha>\` ·' with a 7-40 character hex SHA, got ${JSON.stringify(second)}`, "'Head `<head-sha>` · `<integration>` is already red on these checks, …'");
  }
  if (!ls.slice(2).some((l) => /^- `[^`]+` — .*`[0-9a-f]{7,40}`/.test(l.trim()))) {
    return fail('no red check line follows', "at least one '- `<check>` — <conclusion> on `<integration-sha>` · <run url>' line");
  }
  return ok();
}

// One registry for both modes — kind -> { run, heading }; `null` marks the two kinds
// `audit` matches by shape, not heading.
export const CHECKS = {
  commit: { run: checkCommit, heading: null },
  'pr-body': { run: checkPrBody, heading: null },
  review: { run: checkReview, heading: REVIEW_HEADING },
  withdrawn: { run: checkShaAnnotated(APPROVAL_WITHDRAWN_HEADING, 'check'), heading: APPROVAL_WITHDRAWN_HEADING },
  'rebase-required': { run: checkShaAnnotated(REBASE_REQUIRED_HEADING, 'base branch'), heading: REBASE_REQUIRED_HEADING },
  'changes-requested': { run: checkChangesRequested, heading: CHANGES_REQUESTED_HEADING },
  'integration-red': { run: checkIntegrationRed, heading: INTEGRATION_RED_HEADING },
};

function runCheck(argv) {
  const usage = `usage: node artifacts.mjs check <${Object.keys(CHECKS).join('|')}> <file> [--issue N|#N|PREFIX-N] [--cycle N]`;
  const kind = argv[0];
  const file = argv[1];
  if (!kind || !CHECKS[kind]) die(`check does not recognize kind '${kind}'. ${usage}`);
  if (!file) die(`check needs a file. ${usage}`);

  const opts = { strict: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--issue') {
      const key = normalizeIssue(argv[++i] ?? '');
      if (key === null) die(`--issue must be N, #N or PREFIX-N. ${usage}`);
      opts.issue = key;
    } else if (a === '--cycle') opts.cycle = argv[++i];
    else die(`unrecognized argument '${a}'. ${usage}`);
  }

  if (!existsSync(file)) {
    console.error(`FAIL  ${kind}: file not found: ${file}`);
    console.error('expected: an existing file');
    process.exit(1);
  }
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    console.error(`FAIL  ${kind}: could not read ${file}: ${e.message}`);
    console.error('expected: a readable file');
    process.exit(1);
  }

  const result = CHECKS[kind].run(text, opts);
  if (result.ok) {
    console.log(`ok    ${kind} ${file}`);
    process.exit(0);
  }
  console.error(`FAIL  ${kind}: ${result.detail}`);
  console.error(`expected: ${result.expected}`);
  process.exit(1);
}

// --- audit [<pr>...] [--limit <n>] --- Walk up looking for `.claude/port.config.json`.
/** Only `audit` needs a repository root — `check` reads nothing but the file it was pointed at. */
function findRoot(startDir) {
  let dir = startDir;
  for (;;) {
    if (existsSync(join(dir, '.claude/port.config.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Failure kinds a revision can fix; everything else is graded from history or port-owned state. */
export const REVISION_FIXABLE = ['body', 'commit', 'files', 'cross-surface'];

/** Under `gate` only revision-fixable failures block; without it, every failure does. */
export function gateSplit(failures, gate) {
  if (!gate) return { blocking: failures, warnings: [] };
  return {
    blocking: failures.filter((f) => REVISION_FIXABLE.includes(f.kind)),
    warnings: failures.filter((f) => !REVISION_FIXABLE.includes(f.kind)),
  };
}

function runAudit(argv) {
  const root = findRoot(process.cwd());
  if (!root) die('.claude/port.config.json was not found in this or any parent directory — this repository is not port-managed.');

  const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

  const cfg = readJson('.claude/port.config.json');
  const repo = cfg.repo;
  if (!repo) die('.claude/port.config.json declares no `repo`.');

  const def = (key) => {
    const d = LABELS[key];
    if (!d) die(`no label is defined for key '${key}'.`);
    return d;
  };
  const label = (key) => cfg.labels?.[key] ?? def(key).name;
  const labelEnabled = (key) => {
    const { module } = def(key);
    return module === 'core' || cfg.modules?.[module] === true;
  };

  const marker = label('marker');

  function gh(args) {
    try {
      return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
      if (e.code === 'ENOENT') {
        die('`gh` is not on PATH — this audit reads GitHub through the CLI. Install it and run `gh auth login`.');
      }
      const first = String(e.stderr ?? '').trim().split('\n')[0] || `exited ${e.status}`;
      die(`gh ${args.join(' ')} — ${first}`);
    }
  }
  const ghJson = (args) => JSON.parse(gh(args));

  const usage = 'usage: node artifacts.mjs audit [--gate] [<pr>...] [--limit <n>]';
  const targets = [];
  let limit = 5;
  let gate = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--gate') {
      gate = true;
    } else if (a === '--limit') {
      limit = Number(argv[++i]);
      if (!Number.isInteger(limit) || limit < 1) die(`--limit needs a positive integer. ${usage}`);
    } else if (/^#?\d+$/.test(a)) {
      targets.push(Number(a.replace('#', '')));
    } else {
      die(`unrecognized argument '${a}'. ${usage}`);
    }
  }

  const failures = [];
  const notes = [];
  let checked = 0;
  // `check` is `#<n> <kind>`; the kind is what `gateSplit` classifies on.
  const auditFail = (check, detail) => failures.push({ kind: check.replace(/^#\d+ /, ''), detail: `${check}: ${detail}` });
  const note = (text) => notes.push(text);
  const auditOk = () => checked++;
  /** Fold a `check*` result into the audit's collector, so both modes share the same functions. */
  const fold = (at, result) => (result.ok ? auditOk() : auditFail(at, result.detail));

  const sweep = targets.length === 0;
  if (sweep) {
    const recent = ghJson([
      'pr', 'list', '--repo', repo, '--state', 'all',
      '--label', marker, '--limit', String(limit), '--json', 'number',
    ]);
    if (recent.length === 0) note(`no pull requests carry '${marker}' — nothing to audit`);
    targets.push(...recent.map((p) => p.number));
  }

  const PR_FIELDS = 'number,state,body,labels,author,commits,files,reviews,comments';

  for (const n of targets) {
    const pr = ghJson(['pr', 'view', String(n), '--repo', repo, '--json', PR_FIELDS]);
    const names = pr.labels.map((l) => l.name);

    // The marker is what makes a pull request the pipeline's — a human or bot one is not a deviation.
    if (!names.includes(marker)) {
      note(`#${n}: not a pipeline pull request — skipped`);
      continue;
    }
    const at = (check) => `#${n} ${check}`;

    // --- Body ---
    fold(at('body'), checkPrBody(pr.body ?? ''));

    // --- Reviews --- Only pipeline reviews are checked: by the pull request's own author, or a
    // first line already trying to be a cycle heading.
    const cycles = [];
    const reviewOids = [];
    for (const r of pr.reviews) {
      const first = (lines(r.body)[0] ?? '').trim();
      const byAuthor = r.author?.login && r.author.login === pr.author?.login;
      const looksLikeOne = /code review|cycle/i.test(first);
      if (!byAuthor && !looksLikeOne) continue;
      if (byAuthor && !looksLikeOne && first === '') continue; // an empty drive-by approval

      if (!first.startsWith(REVIEW_PREFIX)) {
        auditFail(at('review'), `body must start with the literal '${REVIEW_PREFIX}' — the cockpit counts it to derive the cycle — got ${JSON.stringify(first)}`);
        continue;
      }
      const result = checkReview(JSON.stringify({ event: 'COMMENT', body: r.body, comments: [] }));
      fold(at('review'), result);
      if (!result.ok) continue;

      const m = REVIEW_HEADING.exec(first);
      cycles.push(Number(m[1]));
      if (r.commit?.oid) reviewOids.push(r.commit.oid);
    }
    if (cycles.length > 0) {
      const sorted = [...cycles].sort((a, b) => a - b);
      const expected = sorted.map((_, i) => i + 1);
      if (sorted.join(',') !== expected.join(',')) auditFail(at('review'), `cycle numbers must run 1..${cycles.length} with no gaps or duplicates, got ${sorted.join(', ')}`);
      else auditOk();
    }

    // --- Zero-diff review bounce --- the override and the check-only recheck share one repeat
    // on a commit.oid; a head past MAX_REVIEWS_PER_SHA means the gate was bypassed.
    {
      const { failures, repeats } = shaReviewViolations(reviewOids);
      for (const { oid, count } of failures) auditFail(at('review'), `${count} reviews share commit ${oid} — the review gate caps a head at ${MAX_REVIEWS_PER_SHA}`);
      for (const { oid, count } of repeats) note(`#${n}: ${count} reviews share commit ${oid} — the one authorized zero-diff re-review (operator override or check-only recheck), not a failure`);
      if (failures.length === 0) auditOk();
    }

    // --- Approval withdrawn / Rebase required / Changes requested --- Each is a fixed heading
    // on line 1 with a SHA below it; one loop over the registry's headings checks all three.
    const shaAnnotated = Object.entries(CHECKS).filter(([, e]) => typeof e.heading === 'string');
    for (const c of pr.comments) {
      const first = (lines(c.body)[0] ?? '').trim();
      for (const [kind, entry] of shaAnnotated) {
        if (first === entry.heading) fold(at(kind), entry.run(c.body));
      }
    }

    // --- Commits ---
    for (const c of pr.commits) {
      const subject = c.messageHeadline ?? '';
      // Merges are recognized by subject (no parent count in this API) and exempt — GitHub writes them.
      if (subject.startsWith('Merge ')) continue;
      const violations = commitViolations(`${subject}\n\n${c.messageBody ?? ''}`);
      if (violations.length === 0) auditOk();
      else for (const v of violations) auditFail(at('commit'), v.detail);
    }

    // --- Labels ---
    const present = (ns, keys) => keys.filter((k) => labelEnabled(k) && ns.includes(label(k))).map(label);
    const violation = stageViolation(present(names, PR_STAGE_KEYS), present(names, PR_REFRESH_KEYS));
    if (violation) auditFail(at('labels'), violation);
    else auditOk();
    if (pr.state === 'MERGED') {
      const unfinished = [...new Set([...present(names, IN_FLIGHT_KEYS), ...present(names, TRIGGER_KEYS)])];
      if (unfinished.length > 0) auditFail(at('labels'), `merged but still labelled ${unfinished.join(', ')} — a merged pull request is terminal`);
      else auditOk();
    }

    // --- Files ---
    const scratch = pr.files.map((f) => f.path).filter((p) => SCRATCH_PATHS.test(p));
    if (scratch.length > 0) auditFail(at('files'), `scratch paths in the diff, which must never be committed: ${scratch.join(', ')}`);
    else auditOk();

    // --- Cross-surface: the issue this closes ---
    const body = lines(pr.body ?? '');
    const closes = /^Closes #(\d+)\s*$/.exec((body[0] ?? '').trim());
    if (closes) {
      const issueNo = Number(closes[1]);
      const issue = ghJson(['issue', 'view', String(issueNo), '--repo', repo, '--json', 'body,labels']);
      const issueBody = issue.body ?? '';
      const issueNames = issue.labels.map((l) => l.name);
      const issueViolation = stageViolation(present(issueNames, ISSUE_STAGE_KEYS), []);
      if (issueViolation) auditFail(at(`labels (issue #${issueNo})`), issueViolation);
      else auditOk();
      if (!/^## Implementation Plan\s*$/m.test(issueBody)) {
        auditFail(at('issue-plan'), `issue #${issueNo} has no '## Implementation Plan' — the pull request implements a plan that is not there`);
      } else {
        auditOk();
      }
      // Both surfaces are checked at the marker's slot, never by searching the whole body —
      // the plan's first non-empty line on the issue, directly under `Closes #N` on the pull request.
      const issuePlan = lines(issueBody).slice(
        lines(issueBody).findIndex((l) => l.trim() === '## Implementation Plan') + 1,
      );
      const prBody = body.slice(1);
      const issueSlotIdx = firstNonEmptyIndex(issuePlan);
      const prSlotIdx = firstNonEmptyIndex(prBody);
      const issueMarked = issueSlotIdx !== -1 && SESSION_MARKER.test(issuePlan[issueSlotIdx].trim());
      const prMarked = prSlotIdx !== -1 && SESSION_MARKER.test(prBody[prSlotIdx].trim());
      if (issueMarked && !prMarked) {
        auditFail(at('cross-surface'), `issue #${issueNo} is marked SESSION REQUIRED but the pull request does not repeat it under 'Closes #${issueNo}'`);
      } else if (!issueMarked && prMarked) {
        auditFail(at('cross-surface'), `the pull request is marked SESSION REQUIRED but issue #${issueNo} is not`);
      } else {
        auditOk();
      }

      // The canonical rendering must appear only at the slot, in pipeline-authored text —
      // the issue's plan block, and the pull request body once `Closes #N` is excluded.
      const outsideIssue = issuePlan.some((l, i) => i !== issueSlotIdx && SESSION_MARKER.test(l.trim()));
      const outsidePr = prBody.some((l, i) => i !== prSlotIdx && SESSION_MARKER.test(l.trim()));
      if (outsideIssue) {
        auditFail(at('issue-plan'), `issue #${issueNo}'s plan renders the canonical SESSION REQUIRED marker outside its slot`);
      } else {
        auditOk();
      }
      if (outsidePr) {
        auditFail(at('cross-surface'), `the pull request renders the canonical SESSION REQUIRED marker outside its slot`);
      } else {
        auditOk();
      }

      // An operator-only testing step on the issue must reach the pull request's testing
      // plan — the human's only warning that one box is theirs alone to tick.
      const issueTesting = section(lines(issueBody), '## Testing') ?? [];
      const issueHasOperatorOnly = issueTesting.some((l) => OPERATOR_ONLY_STEP.test(l));
      if (issueHasOperatorOnly) {
        const plan = section(body, '## Testing plan') ?? [];
        const prHasOperatorOnly = plan.some((l) => OPERATOR_ONLY_STEP.test(l));
        if (!prHasOperatorOnly) {
          auditFail(at('cross-surface'), `issue #${issueNo}'s '## Testing' has an operator-only step that '## Testing plan' does not repeat`);
        } else {
          auditOk();
        }
      }
    }
  }

  // --- Parked sweep --- An item in an in-flight label may be a crashed agent, or one simply
  // still working — this layer cannot tell, so it never fails on one.
  if (sweep) {
    const PARKED_HOURS = 2;
    for (const key of IN_FLIGHT_KEYS.filter(labelEnabled)) {
      const name = label(key);
      for (const [kind, noun] of [['issue', 'issue'], ['pr', 'pull request']]) {
        const items = ghJson([
          kind, 'list', '--repo', repo, '--state', 'open',
          '--label', name, '--limit', '50', '--json', 'number,updatedAt',
        ]);
        for (const it of items) {
          const hours = Math.floor((Date.now() - Date.parse(it.updatedAt)) / 3_600_000);
          if (hours >= PARKED_HOURS) {
            note(`parked: ${noun} #${it.number} has sat in '${name}' for ${hours}h — re-apply its trigger label if no agent is running`);
          }
        }
      }
    }
  }

  for (const n of notes) console.log(`note  ${n}`);
  if (failures.length === 0) {
    console.log(`ok    ${checked} checks passed`);
    process.exit(0);
  }
  const { blocking, warnings } = gateSplit(failures, gate);
  for (const w of warnings) {
    console.error(`warn  ${w.detail}`);
    if (gate) console.error(`::warning::${w.detail}`);
  }
  if (blocking.length === 0) {
    console.log(`ok    ${checked} checks passed, ${warnings.length} warning(s) not fixable by a revision`);
    process.exit(0);
  }
  for (const f of blocking) {
    console.error(`FAIL  ${f.detail}`);
    if (gate) console.error(`::error::${f.detail}`);
  }
  console.error(`\n${blocking.length} failure(s), ${checked} checks run`);
  process.exit(1);
}

// --- screenshots <manifest.json> --issue N --out <file.md> --------------------
export const SCREENSHOT_BRANCH = 'port-screenshots';
const MAX_SCREENSHOTS = 12;
const MAX_PUBLISH_ATTEMPTS = 3;

/** Manifest shape errors as one detail string, or null. `exists` is injected so this stays pure. */
export function manifestViolation(manifest, exists) {
  if (!Array.isArray(manifest) || manifest.length < 1 || manifest.length > MAX_SCREENSHOTS) {
    return `manifest must be a JSON array of 1-${MAX_SCREENSHOTS} entries`;
  }
  const seen = new Set();
  for (const [i, entry] of manifest.entries()) {
    const at = `entry ${i + 1}`;
    if (typeof entry?.file !== 'string' || typeof entry?.label !== 'string') return `${at} needs string 'file' and 'label'`;
    const file = entry.file.replace(/\\/g, '/');
    if (!/\.png$/i.test(file)) return `${at}: '${entry.file}' is not a .png`;
    if (file.startsWith('/') || /^[A-Za-z]:/.test(file) || file.split('/').includes('..')) {
      return `${at}: '${entry.file}' must be a repo-relative path with no '..'`;
    }
    if (!exists(file)) return `${at}: '${entry.file}' does not exist`;
    if (entry.label.trim() === '' || /[\]\n\r]/.test(entry.label)) return `${at}: label must be non-empty, with no ']' or newline`;
    const base = file.split('/').pop();
    if (seen.has(base)) return `${at}: basename '${base}' is used twice`;
    seen.add(base);
  }
  return null;
}

/** A commit-pinned URL that renders for any viewer with repository access. */
export function screenshotUrl(repo, sha, path) {
  return `https://github.com/${repo}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}?raw=true`;
}

/** One block per entry in manifest order: bold label, blank line, image. */
export function renderScreenshots(manifest, urls) {
  return manifest.map((e, i) => `**${e.label}**\n\n![${e.label}](${urls[i]})\n`).join('\n');
}

function runScreenshots(argv) {
  const usage = 'usage: node artifacts.mjs screenshots <manifest.json> --issue N --out <file.md>';
  const manifestFile = argv[0];
  if (!manifestFile) die(`screenshots needs a manifest. ${usage}`);
  let issue;
  let out;
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--issue') issue = argv[++i];
    else if (argv[i] === '--out') out = argv[++i];
    else die(`unrecognized argument '${argv[i]}'. ${usage}`);
  }
  if (!/^\d+$/.test(issue ?? '')) die(`--issue needs an issue number. ${usage}`);
  if (!out) die(`--out needs a file. ${usage}`);

  const root = findRoot(process.cwd());
  if (!root) die('.claude/port.config.json was not found in this or any parent directory — this repository is not port-managed.');
  const repo = JSON.parse(readFileSync(join(root, '.claude/port.config.json'), 'utf8')).repo;
  if (!repo) die('.claude/port.config.json declares no `repo`.');

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch (e) {
    die(`could not read manifest ${manifestFile}: ${e.message}`);
  }
  const bad = manifestViolation(manifest, (rel) => existsSync(join(root, rel)));
  if (bad) die(bad);

  const head7 = run('git', ['rev-parse', '--short=7', 'HEAD']);
  if (!head7.ok) die(`git rev-parse HEAD — ${head7.err}`);

  const scratch = join(root, '.temp');
  mkdirSync(scratch, { recursive: true });
  const base = `issue-${issue}/${head7.out.trim()}`;
  const files = manifest.map((e) => ({ abs: join(root, e.file), path: `${base}/${e.file.replace(/\\/g, '/').split('/').pop()}` }));
  const commitSha = publishFiles({ repo, files, scratch, message: `#${issue} screenshots for ${head7.out.trim()}` });
  writeFileSync(out, renderScreenshots(manifest, files.map((f) => screenshotUrl(repo, commitSha, f.path))));
  console.log(`ok    ${manifest.length} screenshot(s) published at ${commitSha.slice(0, 7)} on ${SCREENSHOT_BRANCH}`);
  process.exit(0);
}

const run = (bin, args) => {
  try {
    return { ok: true, out: execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    if (e.code === 'ENOENT') die(`\`${bin}\` is not on PATH.`);
    return { ok: false, err: String(e.stderr ?? '').trim().split('\n')[0] || `exited ${e.status}` };
  }
};

/** Uploads each file as a blob, commits them to the screenshots branch and returns the commit sha. `files` is `[{ abs, path }]`. */
function publishFiles({ repo, files, scratch, message }) {
  const bodyFile = join(scratch, 'publish-request.json');
  const api = (method, path, body) => {
    const args = ['api', '-X', method, `repos/${repo}/${path}`];
    if (body) {
      writeFileSync(bodyFile, JSON.stringify(body));
      args.push('--input', bodyFile);
    }
    const r = run('gh', args);
    return r.ok ? { ok: true, json: JSON.parse(r.out) } : r;
  };
  const must = (r, what) => (r.ok ? r.json : die(`${what} — ${r.err}`));

  const blobs = files.map((f) => must(
    api('POST', 'git/blobs', { content: readFileSync(f.abs).toString('base64'), encoding: 'base64' }),
    `upload of ${f.path}`,
  ).sha);

  for (let attempt = 1; attempt <= MAX_PUBLISH_ATTEMPTS; attempt++) {
    const ref = api('GET', `git/ref/heads/${SCREENSHOT_BRANCH}`);
    if (!ref.ok && !/404|Not Found/i.test(ref.err)) die(`reading ${SCREENSHOT_BRANCH} — ${ref.err}`);
    const tip = ref.ok ? ref.json.object.sha : null;
    const tree = { tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i] })) };
    if (tip) tree.base_tree = must(api('GET', `git/commits/${tip}`), `reading commit ${tip}`).tree.sha;
    const treeSha = must(api('POST', 'git/trees', tree), 'creating tree').sha;
    const commitSha = must(api('POST', 'git/commits', { message, tree: treeSha, parents: tip ? [tip] : [] }), 'creating commit').sha;
    const moved = tip
      ? api('PATCH', `git/refs/heads/${SCREENSHOT_BRANCH}`, { sha: commitSha, force: false })
      : api('POST', 'git/refs', { ref: `refs/heads/${SCREENSHOT_BRANCH}`, sha: commitSha });
    if (moved.ok) return commitSha;
    if (!/409|422/.test(moved.err)) die(`updating ${SCREENSHOT_BRANCH} — ${moved.err}`);
  }
  return die(`${SCREENSHOT_BRANCH} kept moving under concurrent writers — gave up after ${MAX_PUBLISH_ATTEMPTS} attempts`);
}

// --- mockups <manifest.json> --dir <dir> --key <scope-xxxxxxxx> --out <file.json> -
export const MOCKUP_KEY = /^scope-[a-z0-9]{8}$/;

function runMockups(argv) {
  const usage = 'usage: node artifacts.mjs mockups <manifest.json> --dir <dir> --key <scope-xxxxxxxx> --out <file.json>';
  const manifestFile = argv[0];
  if (!manifestFile) die(`mockups needs a manifest. ${usage}`);
  const given = {};
  for (let i = 1; i < argv.length; i++) {
    if (['--dir', '--key', '--out'].includes(argv[i])) given[argv[i].slice(2)] = argv[++i];
    else die(`unrecognized argument '${argv[i]}'. ${usage}`);
  }
  const { dir, key, out } = given;
  if (!dir || !out) die(`--dir and --out need a value. ${usage}`);
  if (!MOCKUP_KEY.test(key ?? '')) die(`--key must look like scope-a1b2c3d4. ${usage}`);

  const root = findRoot(process.cwd());
  if (!root) die('.claude/port.config.json was not found in this or any parent directory — this repository is not port-managed.');
  const repo = JSON.parse(readFileSync(join(root, '.claude/port.config.json'), 'utf8')).repo;
  if (!repo) die('.claude/port.config.json declares no `repo`.');

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch (e) {
    die(`could not read manifest ${manifestFile}: ${e.message}`);
  }
  const bad = manifestViolation(manifest, (rel) => existsSync(join(dir, rel)));
  if (bad) die(bad);

  const files = manifest.map((e) => ({ abs: join(dir, e.file), path: `scope/${key}/${e.file.replace(/\\/g, '/').split('/').pop()}` }));
  const commitSha = publishFiles({ repo, files, scratch: dir, message: `scope mockups ${key}` });
  writeFileSync(out, JSON.stringify(manifest.map((e, i) => ({ label: e.label, url: screenshotUrl(repo, commitSha, files[i].path) }))));
  console.log(`ok    ${manifest.length} mockup(s) published at ${commitSha.slice(0, 7)} on ${SCREENSHOT_BRANCH}`);
  process.exit(0);
}

function main() {
  const usage = 'usage: node artifacts.mjs check <kind> <file> [--issue N] [--cycle N]\n       node artifacts.mjs audit [--gate] [<pr>...] [--limit <n>]\n       node artifacts.mjs screenshots <manifest.json> --issue N --out <file.md>\n       node artifacts.mjs mockups <manifest.json> --dir <dir> --key <scope-xxxxxxxx> --out <file.json>';
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'check') return runCheck(rest);
  if (mode === 'audit') return runAudit(rest);
  if (mode === 'screenshots') return runScreenshots(rest);
  if (mode === 'mockups') return runMockups(rest);
  die(`unrecognized mode ${JSON.stringify(mode)}. ${usage}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
