import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, pipelineSkillText } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

// Keeps the cockpit rails, liveness reset, cycle cap and zero-diff gate, the TaskList
// liveness contract, and running-plugin staleness.
export default async function ({ expect, fail, ok }: Reporter) {
  // --- Cockpit rails stay checkable preconditions, not bare prohibitions — each was
  // "never do X" prose once, and the cockpit did X anyway. ---
  {
    const skillRel = 'plugins/port/skills/pipeline/SKILL.md';
    const text = readFileSync(join(root, skillRel), 'utf8');

    expect(/\bunblock\b/i.test(text), 'cockpit-rails', `${skillRel} never declares an 'unblock' command`);

    const batchForm = [...text.matchAll(/gh issue edit(?:\s+\d+){2,}/g)];
    expect(!(batchForm.length < 2), 'cockpit-rails', `${skillRel}: expected the batch form 'gh issue edit <n> <n> ...' to appear at least twice, found ${batchForm.length}`);

    expect(text.includes('only when an operator instruction names that item'), 'cockpit-rails', `${skillRel} is missing the gate rail's precondition phrase 'only when an operator instruction names that item'`);

    // The `<labels.approved>` never-touch rail is a precondition too, and the announcement claiming merge-ready has to show its work.
    expect(text.includes('only when a check on it has gone red, or a same-SHA refresh loop is stuck'), 'cockpit-rails', `${skillRel} is missing the approved-carve-out precondition phrase 'only when a check on it has gone red, or a same-SHA refresh loop is stuck'`);

    expect(/every check and its conclusion/.test(text), 'cockpit-rails', `${skillRel}'s approved-announcement copy never shows a check conclusion`);

    // The revise #N route's own precondition, and comment-before-swap ordering so the request survives a failed compare-and-swap.
    expect(text.includes("only when an operator's own message names that pull request and states the change it wants"), 'cockpit-rails', `${skillRel} is missing the revise #N precondition phrase "only when an operator's own message names that pull request and states the change it wants"`);

    const reviseBulletStart = text.indexOf('**"revise #N:');
    if (reviseBulletStart === -1) {
      fail('cockpit-rails', `${skillRel} has no "revise #N: <the change>" conversational command bullet`);
    } else {
      const reviseBulletEnd = text.indexOf('\n- **"auto plan #N"', reviseBulletStart);
      const reviseBullet = reviseBulletEnd === -1 ? text.slice(reviseBulletStart) : text.slice(reviseBulletStart, reviseBulletEnd);
      const commentIdx = reviseBullet.indexOf('gh pr comment');
      const swapIdx = reviseBullet.indexOf('--remove-label "<labels.approved>"');
      expect(!(commentIdx === -1 || swapIdx === -1 || commentIdx > swapIdx), 'cockpit-rails', `${skillRel}'s "revise #N" bullet must post 'gh pr comment' before '--remove-label "<labels.approved>"', so the request survives a failed swap`);
    }
  }

  // --- Liveness reset — the cockpit resets only what it can prove it dispatched: checks the
  // split, its proof artifact, and its one-reset cap are all still named. ---
  {
    const rel = 'plugins/port/skills/pipeline/*.md';
    const text = pipelineSkillText();

    expect(text.includes('.port/dispatch-log.json'), 'liveness-reset', `${rel} never names the '.port/dispatch-log.json' artifact`);
    expect(!text.includes('.temp/dispatch-log.md'), 'liveness-reset', `${rel} still names the retired '.temp/dispatch-log.md'`);

    expect(text.includes("trusts only the current session's entries"), 'liveness-reset', `${rel} is missing the literal phrase "trusts only the current session's entries"`);

    expect(text.includes('re-dispatched once per item per session'), 'liveness-reset', `${rel} is missing the literal phrase 're-dispatched once per item per session'`);

    // A CONFLICTING approved pull request withdraws its approval onto the revising state.
    expect(text.includes('withdraws approval and is set to `<labels.revising>`'), 'liveness-reset', `${rel}'s refresh rule never documents that a CONFLICTING approved pull request withdraws approval and is set to '<labels.revising>'`);

    // `autoPlan` lives in the durable log, so a restart cannot lose it.
    expect(text.includes('autoPlan flags survive a restart'), 'liveness-reset', `${rel} never states that autoPlan flags survive a restart`);
    expect(text.includes('auto plan #N') && text.includes('auto plan off #N'), 'liveness-reset', `${rel} never declares the 'auto plan #N' / 'auto plan off #N' commands`);
  }

  // --- Unconditional cycle cap and the zero-diff review gate: the cap must never carry a
  // "findings still exist" qualifier that a clean-but-unmerged bounce never trips. ---
  {
    const skillRel = 'plugins/port/skills/pipeline/SKILL.md';
    const pipelineRel = 'plugins/port/docs/PIPELINE.md';
    const skillText = readFileSync(join(root, skillRel), 'utf8');
    const pipelineText = readFileSync(join(root, pipelineRel), 'utf8');

    const capStart = skillText.indexOf('### Cycle cap');
    if (capStart === -1) {
      fail('cycle-cap', `${skillRel} has no '### Cycle cap' section`);
    } else {
      const capEnd = skillText.indexOf('\n## ', capStart);
      const capSection = capEnd === -1 ? skillText.slice(capStart) : skillText.slice(capStart, capEnd);

      expect(!capSection.includes('and the latest review still produced Critical or Medium findings'), 'cycle-cap', `${skillRel}'s cycle cap still carries the 'and the latest review still produced Critical or Medium findings' qualifier — this is exactly what let #157 bounce through 7 clean cycles`);

      expect(capSection.includes('unconditional'), 'cycle-cap', `${skillRel}'s cycle cap section never states the cap is 'unconditional'`);
    }

    const combinedText = pipelineSkillText();
    const zeroDiffStart = combinedText.indexOf('Zero-diff review gate');
    if (zeroDiffStart === -1) {
      fail('zero-diff-review', `plugins/port/skills/pipeline/*.md never declares a 'Zero-diff review gate'`);
    } else {
      const zeroDiffEnd = combinedText.indexOf('\n**File contention gate', zeroDiffStart);
      const zeroDiffSection = zeroDiffEnd === -1 ? combinedText.slice(zeroDiffStart) : combinedText.slice(zeroDiffStart, zeroDiffEnd);
      for (const phrase of ['commit.oid', 'headRefOid', '## Gate cleared', 'Blocked only by checks:', 'Override review']) {
        expect(zeroDiffSection.includes(phrase), 'zero-diff-review', `plugins/port/skills/pipeline/*.md's zero-diff review gate never names '${phrase}'`);
      }
    }

    const markerLine = 'Blocked only by checks:';
    for (const rel of ['plugins/port/agents/review-agent.md', 'plugins/port/docs/FORMATS.md', 'plugins/port/docs/PIPELINE.md', 'plugins/port/tools/artifacts.mjs']) {
      expect(readFileSync(join(root, rel), 'utf8').includes(markerLine), 'zero-diff-review', `${rel} never names the check-only marker '${markerLine}'`);
    }
    const basisLine = 'Blocked by code findings.';
    for (const rel of ['plugins/port/agents/review-agent.md', 'plugins/port/docs/FORMATS.md', 'plugins/port/tools/artifacts.mjs']) {
      expect(readFileSync(join(root, rel), 'utf8').includes(basisLine), 'zero-diff-review', `${rel} never names the basis line '${basisLine}'`);
    }
    const pluginRevise = readFileSync(join(root, 'plugins/port/agents/revise-agent.md'), 'utf8');
    expect(pluginRevise.includes('gh run rerun --job'), 'zero-diff-review', `plugins/port/agents/revise-agent.md never names 'gh run rerun --job'`);
    expect(!pluginRevise.includes('cannot be re-run: leave it'), 'zero-diff-review', `plugins/port/agents/revise-agent.md leaves an un-rerunnable check and hands back`);
    expect(pluginRevise.includes('check-unfixable'), 'zero-diff-review', `plugins/port/agents/revise-agent.md never names the 'check-unfixable' escalation cause`);
    for (const rel of [skillRel, 'plugins/port/docs/RECOVERY.md', 'plugins/port/skills/pipeline/TICK-PROSE.md']) {
      const text = readFileSync(join(root, rel), 'utf8');
      expect(text.includes('Override review') && !text.includes('Back to review'), 'zero-diff-review', `${rel} must name the one-more-review option 'Override review', never 'Back to review'`);
    }

    expect(pipelineText.includes('unconditional'), 'cycle-cap', `${pipelineRel} never states the cycle cap is 'unconditional'`);

    expect(pipelineText.includes('Zero-diff review'), 'zero-diff-review', `${pipelineRel} carries no 'Zero-diff review' rule`);
  }

  // --- The integration-red hold: a pull request whose red check is also red on the integration
  // branch forms no verdict, so every file that names the comment keeps the literal and the hold window. ---
  {
    const heading = '## Integration red';
    for (const rel of ['plugins/port/agents/review-agent.md', 'plugins/port/docs/PIPELINE.md', 'plugins/port/docs/FORMATS.md', 'plugins/port/skills/pipeline/TICK-PROSE.md', 'plugins/port/skills/pipeline/SKILL.md']) {
      expect(readFileSync(join(root, rel), 'utf8').includes(heading), 'integration-red', `${rel} never names the literal '${heading}'`);
    }
    const window = '24 hours';
    for (const rel of ['plugins/port/docs/PIPELINE.md', 'plugins/port/skills/pipeline/TICK-PROSE.md']) {
      expect(readFileSync(join(root, rel), 'utf8').includes(window), 'integration-red', `${rel} never states the hold window as '${window}'`);
    }
    expect(readFileSync(join(root, 'plugins/port/docs/PIPELINE.md'), 'utf8').includes('Red on integration'), 'integration-red', 'plugins/port/docs/PIPELINE.md carries no "Red on integration" rule');
  }

  // --- Liveness is a TaskList call, never a label inference: checks the unconditional-call
  // contract, the inverse-sign rail, and that both stop paths name TaskList and TaskStop. ---
  {
    const rel = 'plugins/port/skills/pipeline/*.md';
    const text = pipelineSkillText();

    expect(/a tick that reports on liveness without a `?TaskList`? call this tick has failed/i.test(text), 'liveness-call', `${rel} is missing the literal unconditional-call phrase 'a tick that reports on liveness without a TaskList call this tick has failed'`);

    expect(text.includes('not evidence of liveness or of non-liveness'), 'liveness-call', `${rel} is missing the literal inverse-sign phrase 'not evidence of liveness or of non-liveness'`);

    expect(text.includes('stale UI element'), 'liveness-call', `${rel} never names the 'stale UI element' failure the liveness recipe exists to prevent`);

    expect(!(/\bI don't have a way to\b.*\bagent\b/i.test(text) || /the tool is unavailable\.[^N]/i.test(text)), 'liveness-call', `${rel} appears to claim the TaskList tool is unavailable somewhere outside the never-do rail`);

    const stopN = /- \*\*"stop #N"[\s\S]*?(?=\n- \*\*"stop everything")/.exec(text)?.[0] ?? '';
    const stopAll = /- \*\*"stop everything"[\s\S]*?(?=\n## Pacing)/.exec(text)?.[0] ?? '';
    for (const [label, section] of [['stop #N', stopN], ['stop everything', stopAll]]) {
      if (!section) {
        fail('liveness-call', `${rel} has no '${label}' entry under Stop controls to check`);
        continue;
      }
      for (const tool of ['TaskList', 'TaskStop']) {
        expect(section.includes(tool), 'liveness-call', `${rel}'s '${label}' entry never names '${tool}'`);
      }
    }
  }

  // --- Running-plugin staleness is resolved, not printed from a path: the resolution
  // mechanism, the tick-state field, CONTRIBUTING.md's ground-truth test, and that staleness prose in PREFLIGHT.md never hard-codes this repository's own name. ---
  {
    const unionRel = 'plugins/port/skills/pipeline/*.md';
    const preflightRel = 'plugins/port/skills/pipeline/PREFLIGHT.md';
    const contributingRel = 'CONTRIBUTING.md';
    const unionText = pipelineSkillText();
    const preflightText = readFileSync(join(root, preflightRel), 'utf8');
    const contributingText = readFileSync(join(root, contributingRel), 'utf8');

    for (const phrase of ['installed_plugins.json', 'gitCommitSha', 'known_marketplaces.json', 'commits behind']) {
      expect(unionText.includes(phrase), 'plugin-staleness', `${unionRel} never names '${phrase}'`);
    }

    expect(unionText.includes('local > project > user'), 'plugin-staleness', `${unionRel} never states the 'local > project > user' scope precedence`);

    const tickStateMentions = [...unionText.matchAll(/Plugin staleness/g)].length;
    expect(!(tickStateMentions < 2), 'plugin-staleness', `${unionRel} names 'Plugin staleness' only ${tickStateMentions} time(s) — it must appear in both the Startup preflight tick-state template and the Tick procedure's field list`);

    expect(!(!contributingText.includes('git rev-list --count') || !contributingText.includes('diff -rq')), `plugin-staleness`, `${contributingRel} is missing one half of the three-way test ('git rev-list --count' and 'diff -rq')`);

    expect(/a cache path is not evidence of a stale copy/i.test(contributingText), 'plugin-staleness', `${contributingRel} is missing the literal correction 'a cache path is not evidence of a stale copy'`);

    // The staleness prose must derive the marketplace, owner, and target ref from
    // config/the plugin registry — never hard-code this repository's own name. UX-state blockquote lines are exempt.
    const start = preflightText.indexOf('**Step 4 — integration drift');
    const end = preflightText.indexOf('**Step 5 — label vocabulary');
    if (start === -1 || end === -1) {
      fail('plugin-staleness', `${preflightRel} is missing the Startup preflight staleness step (Step 4 → Step 5)`);
    } else {
      const proseLines = preflightText
        .slice(start, end)
        .split('\n')
        .filter((line) => !line.trim().startsWith('>'));
      const prose = proseLines.join('\n');
      for (const literal of ['port-ai-app/port', '`dev`', '0.1.0']) {
        expect(!prose.includes(literal), 'plugin-staleness', `${preflightRel}'s staleness step names the literal '${literal}' outside a UX-state example — it must derive from config or the plugin registry`);
      }
    }
  }

  // --- Operator-facing copy names the ticket, never a bare PR number — a bare `PR #<n>` is
  // always the pull request's own number, silently divergent from the ticket number. ---
  {
    const skillRel = 'plugins/port/skills/pipeline/SKILL.md';
    const pipelineRel = 'plugins/port/docs/PIPELINE.md';
    const unionRel = 'plugins/port/skills/pipeline/*.md';
    const skillText = readFileSync(join(root, skillRel), 'utf8');
    const pipelineText = readFileSync(join(root, pipelineRel), 'utf8');
    const unionText = pipelineSkillText();

    const bareNumberMatch = /\bPR #/.exec(unionText);
    if (bareNumberMatch) {
      const line = unionText.slice(0, bareNumberMatch.index).split('\n').length;
      fail('cockpit-numbering', `${unionRel} still carries a bare 'PR #' at or near line ${line} — operator-facing copy names the ticket number, never the pull request's own`);
    } else {
      ok();
    }

    expect(skillText.includes("names the ticket number, never the pull request's own"), 'cockpit-numbering', `${skillRel} is missing the literal rule phrase 'names the ticket number, never the pull request's own'`);

    expect(!pipelineText.includes('the command takes the pull request number'), 'cockpit-numbering', `${pipelineRel} still carries the stale caveat 'the command takes the pull request number' — /port:implement now resolves a ticket to its pull request (#281)`);
    expect(!unionText.includes('the command takes the pull request number'), 'cockpit-numbering', `${unionRel} still carries the stale caveat 'the command takes the pull request number' — /port:implement now resolves a ticket to its pull request (#281)`);
  }
}
