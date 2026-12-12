# Tick procedure (prose)

Read alongside `SKILL.md`, not a standalone component. This is the tick engine — every decision below (the tick procedure, refresh sweep, contention gate, zero-diff gate, liveness cross-check, cycle cap, and pacing ladder) is a model judgment, made from the labels in `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Label lifecycle" and the dispatch log in `.port/dispatch-log.json`. **Step 6 — Housekeeping** (worktree hygiene, and the denial/unowned/ungated/plugin-staleness reports) lives in `SKILL.md` itself, read alongside this document.

**The labels are the record.** The seven labels are `port`, `needs you`, `planning`, `implementing`, `reviewing`, `revising` and `approved`. An item's state is one of the five state labels or none (queued), with `<labels.needsYou>` optionally on top. Every write below is a label change, and once a pull request exists the cockpit writes the pull request and its issue in the same step, pull request first.

## Tick procedure

On start and on every wakeup, run one polling pass.

**Step 0 — read the resolved vocabulary.** Before the query below, Read `.temp/label-vocabulary.md`. If it is absent, or names a different `<repo>` than this session's, re-run Startup preflight's **Step 5 — label vocabulary** first. Every `labels: [...]` list and every `--jq` label comparison this tick is copied verbatim from that file — never retyped from the placeholders shown below, and never reconstructed from memory. Then Read `.temp/tick-state.md`; if it is absent or names a different `<repo>`, re-run Startup preflight's **Step 8 — tick state** first. Then Read `.port/dispatch-log.json` (Startup preflight **Step 7**); an invalid log stops every dispatch and reset this tick and is reported once.

**An empty queue is never reported as "all clear" while the file's verdict is `unverified`, `mis-resolved`, or `partial`.** Say the queue could not be confirmed instead, and name the verdict — a blank result under any of those is at least as likely a resolution failure as a genuinely empty queue. Once the verdict is `verified`, an empty result is trustworthy and reports normally.

**Step 0.5 — the resume line.** Before anything else in the tick, compare the `Date:` response header you are about to read (below) against `.temp/tick-state.md`'s `Last tick` + `Scheduled`. If the gap materially overshoots what was scheduled, emit the **Resumed after a gap** message (see UX states) before any other line — items may have changed unattended — and treat this tick as changed (reset the pacing ladder to the floor; see Pacing).

**One query, one round trip.** Write `.temp/tick-query.graphql` (Write tool — the aliases vary tick to tick) and run it with `--include` so the response carries a `Date:` header, the only authoritative clock this session has:

```bash
gh api graphql --include -F query=@.temp/tick-query.graphql --jq '{data, errors, rateLimit: .data.rateLimit}'
```

The query is one `repository(owner:"<owner>", name:"<name>")` selection with one alias per set this tick needs, plus top-level `viewer { login }` and `rateLimit { cost remaining }`. Every connection carries `totalCount` beside `nodes`, and every issue/pull-request node carries `assignees(first:5){ nodes { login } }` — ownership is partitioned client-side, so **no alias filters by assignee**. Aliases, `states: OPEN` on every connection:

- **`queued`** — issues labelled `<labels.port>`, filtered client-side to those holding no state label.
- **5 state sets** — `planning` (adds `body`, `comments(last:20){ nodes { body createdAt author { login } } }`, `updatedAt`), `implementing` (adds `body`), `reviewing` (adds `mergeable`, `headRefOid`, `reviews(first:30){ nodes { body submittedAt commit { oid } } }` for the zero-diff gate below, `comments(last:20){ nodes { body createdAt } }` for its `## Gate cleared` exception, `timelineItems(last:20, itemTypes:[UNLABELED_EVENT]){ nodes { ... on UnlabeledEvent { createdAt label { name } } } }` for its `<labels.needsYou>` clear, and the head commit's `statusCheckRollup` for its check-only hold), `revising` (adds `body`, `mergeable`, `headRefOid`, `reviews(first:30){ nodes { body } }` for the cycle cap, and `comments(last:20){ nodes { body createdAt } }` for its operator-granted cycles and the newest `## Rebase required`), `approved` (adds `headRefOid`, `mergeable`, and the latest commit's `statusCheckRollup` — see below).
- **`needsYou`** — the gate set, the issues and pull requests carrying `<labels.needsYou>`.
- **Unconditional** — `allOpenPRs: pullRequests(states: OPEN, first: 100){ totalCount nodes { number title headRefName baseRefName body labels(first:20){nodes{name}} assignees(first:5){nodes{login}} timelineItems(last: 30, itemTypes: [LABELED_EVENT, UNLABELED_EVENT]){ nodes { ... on LabeledEvent { createdAt label { name } } ... on UnlabeledEvent { createdAt label { name } } } } } }` — the duplicate-pull-request sweep's, the stranded sweep's and the ungated sweep's source; only the last's filter and report stay under `approvalGate`.
- **`integrationHistory`** — `ref(qualifiedName: "refs/heads/<integration>") { target { ... on Commit { history(first: 5) { nodes { oid statusCheckRollup { contexts(first: 50) { nodes { … } } } } } } } }`, the same context selection as the rollups above. It is what the integration-red hold below compares a named check against; an errored or absent alias is **unreadable**, never an empty read.
- **One `pullRequest(number: N)` alias per number in `.temp/tick-state.md`'s `Announced approved`** (`state`, `mergedAt`, `closed`, `headRefOid`, `mergeable`, `statusCheckRollup`) — the approved re-verify and merged-pull-request reconciliation, in the same call.
- **`pluginRepo`, when Startup preflight step 4 resolved a staleness comparison target** — the `ref(qualifiedName: "<target-ref>") { compare(headRef: "<installed-sha>") { behindBy } }` alias, recomputed every tick; see "Plugin staleness" under Housekeeping. Omitted for the rest of the session when step 4 found no computable target.

The `approved` alias's `statusCheckRollup` shape (and the per-announced-number aliases' too) is `commits(last:1){ nodes { commit { statusCheckRollup { state contexts(first:50){ nodes { __typename ... on CheckRun { name conclusion detailsUrl } ... on StatusContext { context state targetUrl } } } } } } }` — reduced per `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Check evidence". **The disposition map** ("Check evidence" → "Dispositions") is the approval-gate excusal plus every `checks.<name> = infrastructure` entry from `CLAUDE.md`, already read at Startup preflight's **Step 5.5** — reuse that read rather than re-reading `CLAUDE.md` mid-tick; that step's `overrides` read is also what resolves every `labels.*` name.

**Do not move `SESSION REQUIRED` detection into a `--jq` filter.** Keep `body` in the aliases that carry it and read the literal substring from the Read/Write-tool-visible result.

**Failure is fail-closed on actions, never on reporting:**

- **`errors` present, `data` still present and usable** — treat only the aliases named in `errors[].path` as unavailable; emit the **Truncated alias** UX state for each. Never read an unavailable alias as empty.
- **No `data` at all** — a **blind tick**: emit the **Blind tick** UX state, dispatch nothing, run no hygiene, reset nothing, and still call `ScheduleWakeup` at the floor cadence (see Pacing). Never say "all clear" on a blind tick.
- **A connection's `totalCount` exceeds its `nodes` length** — that set is **truncated, not complete**: emit the **Partial response** UX state, act only on what came back, and never report that state as empty.
- **The call errors outright (non-zero exit with no parseable JSON at all)** — same as no `data`: a blind tick.

**Cost budget.** Read the actual `rateLimit.cost` from the response. At the pacing floor (270s) the one query is well under 200 points/hour, so headroom is never a constraint at any rung of the ladder.

**Ownership is enforced client-side.** Partition each set's nodes against `viewer.login` into **mine** (act on it), **another operator's** (skip, never act), and **unowned** (report via the Unowned report, never act). **An item whose `assignees` do not include the viewer's login is never acted on, only reported.** Narrow the unowned partition to items carrying a state or gate label, so an unlabelled backlog item is not reported. The ungated sweep (`allOpenPRs`, under `approvalGate`) reports pull requests carrying a state label but **not** `<labels.port>`; it is never assignee-filtered, since a worktree belongs to the checkout regardless of who owns the item.

**Label reconciliation (see `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "State invariant").** Before step 2 below, invert the state sets into a number → labels map. An item holding two or more state labels, outside the transient `planning` + `implementing` approval, is **excluded from steps 2–5's actions this tick** — no dispatch, no gate, no automatic write — and reported, never repaired or escalated. Compute the duplicate-pull-request sweep from the same `allOpenPRs` alias, with the same predicate `impl-agent`'s own existing-work lookup uses (`Closes #N`, or the branch's leading `N-` prefix), restricted to pull requests based on `<integration>`. Report both sets change-only against `.temp/tick-state.md`'s `Contradictions reported`/`Duplicates reported` — a signature absent from a **complete** read is announced cleared once; when any feeding alias came back unavailable or truncated this tick, a signature is carried forward instead. Fold the liveness cross-check's own "no current-session entry" and "died twice" branches (step 5 below) into the same change-only shape, against `Orphans reported`.

Then, in this order. Steps 7 and 8 are split apart deliberately — they are the two that get skipped when folded into closing prose, so each is its own checkable action:

1. **Reconcile merged pull requests.**
2. **Handle human gates** — `needs you` items wait; a removed `<labels.needsYou>` is the unblock, and the plan gate, `approved` re-verify and operator commands are in `SKILL.md`.
3. **Announce every session-required item.**
4. **Unless draining, dispatch** for every remaining actionable item (all `Agent` calls in one message), per the stage mapping in `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Stage mapping" — a pull request whose mergeability reads `CONFLICTING` is refreshed instead of reviewed; see "Refresh sweep". An `<labels.implementing>` issue whose plan claims enough non-shared files an in-flight item already claims is **held** instead of dispatched; see "File contention gate". Reaching this step already implies ownership verdict `terminal`, so every dispatch, the Refresh sweep, the Zero-diff review gate's own escalation, and the Cycle cap below all run unconditionally. **Every dispatch writes its entry to `.port/dispatch-log.json`** — item, stage, mode, this session's id, the `TaskList` task id, the time, `state: dispatched` — before the tick moves on.
5. **Liveness cross-check** — call `TaskList` **first, unconditionally**, before anything else in this step (an empty in-flight set is not a reason to skip it — it is the case a stall is invisible in), then correlate the in-flight items against its result and this session's own log entries; re-dispatch what this session provably lost, report every other case, and handle a usage-limit condition (see "Liveness" and "Agent questions and blockers" below).
6. **Housekeeping** — run worktree hygiene, then the denial (this file's own "Denial report" below), unowned, ungated, and plugin-staleness reports (only the ones whose sets changed since `.temp/tick-state.md`'s remembered sets). See `SKILL.md` → "Housekeeping". Prune the dispatch log's entries and `autoPlan` flags for closed or `approved` items here.
7. **Call `ScheduleWakeup`**, skipped only while draining. **A non-draining tick that ends without this call has failed**, no matter how much of the above happened.
8. **Write `.temp/tick-state.md` fresh** (Write tool) — `Last tick` and `Scheduled` from this tick's `Date:` header and the delay actually passed to `ScheduleWakeup`, plus the updated `Cadence step`, `No-change ticks`, `Denials consumed`, `Plugin staleness`, `Refreshed`, `Budget holds`, the three remembered report sets, and `Contradictions reported`/`Duplicates reported`/`Orphans reported`.
9. **Only then, write the tick report.** Its closing "next tick" line is the record of step 7: state the delay you actually passed to `ScheduleWakeup`, or that you are draining and skipped the call. **Every report carries a Liveness clause** naming the live agent count and each live agent's `description` (see UX states) — the number cannot be written without step 5's `TaskList` call.

**Never busy-wait inside a tool call.** The next tick is how this cockpit waits — never `sleep`, never `gh pr checks --watch`, never any chained wait. A check unconcluded this tick is re-read next tick, exactly as the approved re-verify already does; background-agent completions wake this session between scheduled ticks regardless.

**Merged-pull-request reconciliation (each tick).** The `approved` alias and the per-announced-number aliases are open-only, so a merged pull request silently drops out — **never trust in-session memory for "awaiting merge."** Diff `.temp/tick-state.md`'s `Announced approved` against the live result; for each number whose alias came back null or whose `state` is no longer `OPEN`, confirm from the same response (`state`, `mergedAt`, `closed` — no follow-up `gh pr view`) and announce it once. If merged or closed, **remove it from `Announced approved`**, drop its dispatch-log entry and `autoPlan` flag, and reclaim its worktree (see "Worktree hygiene" — one `node "${CLAUDE_PLUGIN_ROOT}/tools/worktrees.mjs" reclaim --issue <n>` call per confirmed number).

**Mergeability gate (each tick, step 4, before dispatching review).** The `reviewing` alias already reads `mergeable`. Branch on it per item:

- **`MERGEABLE`** — dispatch normally.
- **`CONFLICTING`** — do not dispatch review. Handled by the **Refresh sweep** below.
- **`UNKNOWN`** — GitHub has not computed it yet (normal on a freshly opened pull request). Hold review one tick and report:

  > ⏳ #134's pull request: mergeability still `UNKNOWN` — holding review one tick.

  On a **second** consecutive `UNKNOWN` tick for the same pull request, dispatch review anyway — `review-agent` re-checks mergeability itself before posting — and say so:

  > ⚠️ #134's pull request: mergeability still `UNKNOWN` after two ticks — dispatching review anyway; it re-checks before it posts.

**Refresh sweep (each tick, step 4).** Candidates: the union of `<labels.reviewing>` ∪ `<labels.approved>` reading `mergeable: CONFLICTING`. Process oldest pull request number first, up to the per-tick cap. A refresh is the `<labels.revising>` state in refresh mode — `revise-agent` reads the newest `## Rebase required` comment to pick it.

1. **Same-SHA guard** — never refresh a head SHA this session already refreshed. This pull request's `.temp/tick-state.md` `Refreshed:` entry (`#<pr>@<sha>×<count>`) recorded the same sha as the current `headRefOid`? Refreshing again would change nothing — **add `<labels.needsYou>` instead** on top of its current state (a stuck refresh loop is its own authorising fact for `approved`, which is also set to `<labels.revising>`), comment naming the stuck sha:

   > ⛔ #134's pull request still reads `CONFLICTING` at `cb2dc1a`, which I already refreshed this session — a second refresh would change nothing. Marked `needs you`. Say `unblock #134` once you know why the rebase isn't clearing it.

2. **Otherwise, refresh it.** Write `.temp/rebase-required-<pr>.md` (`${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Rebase required"), comment it, then set the pull request and its issue to `<labels.revising>`, removing the label the candidate came from. A `CONFLICTING` `<labels.approved>` candidate withdraws approval and is set to `<labels.revising>`. Dispatch `revise-agent` in refresh mode this same tick. Update `Refreshed:`: carry the count forward (`+1`) when the prior sha moved via this session's own logged refresh; otherwise (an outside push) reset it to `1`. Report, e.g.:

   > 🔄 #134's pull request conflicts with `dev` — refreshing it (rebase + force-push) rather than calling it a revision; nothing found anything wrong with it. It goes back to `reviewing` once the refresh lands.

3. **Bounds** — at most 3 consecutive refreshes per pull request: step 2's count reaching `4` escalates instead of refreshing again, same form as step 1; and at most 5 refreshes per tick, oldest first — any remainder waits for the next tick, reported.

An entry is dropped from `Refreshed:` once its pull request reads `MERGEABLE`, since a refresh consumes no review cycle — see "Cycle cap".

**Stranded pull requests (each tick, #494).** `allOpenPRs` already carries every open pull request's labels, assignees and label timeline — no extra round trip. An entry that is yours, carries `<labels.port>`, and holds no state label at all has had a stage exit without leaving a state behind. Debounce one tick against `.temp/tick-state.md`'s own `Stranded:` list (`#<pr>` entries):

- **First sighting** — add it to `Stranded:` and report, nothing else: *"⚠️ #134's pull request carries no pipeline label — rechecking next tick."*
- **Still stranded next tick** — walk the label timeline newest to oldest for the most recent state label it lost. Found → `gh pr edit <pr-number> --repo <repo> --add-label "<restored label>"` and report *"🔧 Restored `<label>` on #134's pull request (last label it held)."* Nothing recoverable → add `<labels.needsYou>`, write `.temp/escalation-<n>.md` (`## Pipeline Escalation`: "carried only `port`; last label state not recoverable from the timeline"), comment, and report it.
- **Gone** (it now carries a state label again) — drop it from `Stranded:` silently.

Every pull request is named by ticket, per "## Numbering".

**Zero-diff review gate (each tick, step 4, after the mergeability gate, before dispatching review).** A head a `## Code Review` has already been submitted against gets no second cycle — a clean review that keeps not merging (a liveness re-dispatch, an `## Approval withdrawn` bounce, a manual re-label) is otherwise invisible to both the cap below and to review itself. The `reviewing` alias already carries `headRefOid`, `reviews` (with `submittedAt` and `commit.oid`), and `comments` for exactly this — no extra round trip. A `CONFLICTING` pull request is handled by the Refresh sweep above and never reaches this test.

1. From the alias's `reviews`, take the newest node whose `body` starts with the literal `## Code Review`. **None** → dispatch.
2. Its `commit.oid` differs from `headRefOid` → **dispatch**. Real progress always moves the head.
3. Equal, **and** a `## Gate cleared` comment **or** a `<labels.needsYou>` unlabeled event (from the alias's `timelineItems`) is newer than that review's `submittedAt` → **dispatch, once**. A removed `<labels.needsYou>` is that clear. The next review resets the comparison by construction.

   **Escalation dedup (steps 2a, 2b and 4, and the cycle cap).** Every escalation below ends with a hidden marker line `<!-- port:escalation <cause> <head-sha> -->`. When the newest `## Pipeline Escalation` in the alias's `comments` already ends with the same marker, skip the `gh pr comment` and still run the label write and the announcement.
2a. **Per-SHA cap.** Equal at step 2, count the `## Code Review` nodes whose `commit.oid` equals `headRefOid`. At or above `MAX_REVIEWS_PER_SHA` (2) → **do not dispatch**, whatever a `## Gate cleared` or a check-only marker says. The way past it is a new head. Write `.temp/sha-cap-<pr>.md`:

   ```
   ## Pipeline Escalation
   Cycle <n> was the second review of `<sha>`, the most one head gets. A new head is the way past it.
   <!-- port:escalation sha-cap <sha> -->
   ```

   then comment it, add `<labels.needsYou>` on top of `<labels.reviewing>`, and announce that #<n>'s pull request hit the per-SHA review cap and that a new head is the only way forward.
2b. **Integration-red hold.** Evaluated before steps 1–3, since a first review can be held too. Applies when the newest `## Integration red` comment names a head SHA the current `headRefOid` starts with, and no `## Gate cleared` comment or `<labels.needsYou>` unlabeled event is newer than it — a push, including a refresh, ends the hold by changing the head. Parse its `- `<check>` — ` lines for the named checks, then reduce `integrationHistory` to each check's latest **concluded** status by name, newest commit first, and take the first match:
   - **Every named check is green on `<integration>`** → **do not dispatch review**. Treat the pull request as a Refresh sweep candidate with source `<labels.reviewing>`, subject to the same-SHA guard and the per-tick cap, but post no `## Rebase required` comment — the refresh is not a conflict. Announce:

     > 🔄 #157's pull request: `dev` is green again on `test`, which held it. Refreshing it onto `dev` so review resumes on a head that includes the fix.
   - **The clock is at or past the comment's `createdAt` plus 24 hours, or either is unreadable** → **do not dispatch**. Write `.temp/integration-red-escalation-<pr>.md` — a `## Pipeline Escalation` body with no `### D<n>` blocks, naming the checks (each backtick-quoted, comma-separated) and the head SHA:

     ```
     ## Pipeline Escalation
     `<integration>` stayed red on <checks> for 24 hours, so review of `<head-sha>` never resumed.
     The failure is not from this diff. Fix `<integration>`, then refresh the branch.
     <!-- port:escalation integration-red <head-sha> -->
     ```

     then comment it, add `<labels.needsYou>`, and announce:

     > ⛔ #157's pull request has been held 24 hours on `dev` being red at `test`. Marked `needs you` and commented. Say `unblock #157` and choose **Refresh and re-review** once `dev` is fixed, or **Override review** to grade it anyway.
   - **Otherwise** — a named check still red or absent, or `integrationHistory` unreadable → **do not dispatch**, no write, and announce:

     > ⏸️ #157's pull request: `dev` is red on `test`, so review is on hold. It refreshes automatically once `dev` is green; at 14:32 tomorrow I'll mark it `needs you`.

   The hold keeps the item at `<labels.reviewing>` without `needs you`, so a hold that escalated early could never clear itself without an operator. It fails toward holding on an unreadable `integrationHistory`. A held tick counts as work that moves without a human, so the wakeup stays at the floor.
3b. **Check-only hold.** Applies only when the newest review's body line 3 matches `^Blocked only by checks: `[^`]+`(, `[^`]+`)*$` (the marker `review-agent` writes only when every blocking finding is a red check), exactly one `## Code Review` carries this `commit.oid`, and the alias's rollup is readable. Reduce the rollup to the latest entry per check name, then take the first match:
   - **A named check is absent from the rollup** → step 4.
   - **Every named check concluded green, and no blocking check in the rollup is red or pending** → **dispatch, once**, and announce:

     > 🔁 #157's pull request: cycle 3 at `cb2dc1a` was blocked only by `test`, which has since passed on the same head. Dispatching one re-review instead of escalating.
   - **A named check is unconcluded** → **do not dispatch**, no write, and announce:

     > ⏳ #157's pull request: `test` is re-running on `cb2dc1a`, and it's the only thing cycle 3 blocked on. Review is on hold until it finishes.
   - **A named check is red, and the clock is before the review's `submittedAt` plus 120 minutes** → **do not dispatch**, no write, and announce:

     > ⏸️ #157's pull request: cycle 3 was blocked only by `test`, which is still red on `cb2dc1a`. If it's flaky, re-run it on GitHub and I'll re-review automatically once it passes. If it's still red at 14:32 I'll mark it `needs you`.
   - **Otherwise**, including an unreadable clock → step 4.

   The hold keeps the item at `<labels.reviewing>`. It re-reviews rather than promoting because only `review-agent` applies `<labels.approved>`. A held tick still counts as work that moves without a human, so the wakeup stays at the floor.
3c. **Pre-review rerun.** Before any dispatch from steps 1, 3 or 3b, reduce the rollup to the latest entry per check name and consider each `blocking` check except the history-derived one (the job in `.github/workflows/artifacts.yml`). Its `.temp/tick-state.md` `Reran:` entry (`#<pr>@<sha>: <check>@<time>`, one per rerun) counts only when its sha equals `headRefOid`. **A check red on its first attempt, with no entry, whose link is a GitHub Actions job (`/actions/runs/<run>/job/<job>`)** → **do not dispatch**: run `gh run rerun <run-id> --failed --repo <repo>` once per run, record `#<pr>@<sha>: <check>@<clock>` in `Reran:`, and announce that #<n>'s `<check>` failed on its first attempt and was rerun, with review held until it concludes. **A check with an entry that is unconcluded, or whose newest entry started before the recorded time inside 10 minutes of it** → **do not dispatch**, no write, announce the hold. Anything else → dispatch as the step decided. No review cycle is consumed; a lost `Reran:` costs at most one extra rerun per check. `revise-agent`'s check-only re-run stays as the fallback for a check this step cannot rerun.
4. Otherwise → **do not dispatch**. Write `.temp/zero-diff-<pr>.md` — a `## Pipeline Escalation` body (no `### D<n>` blocks, so `unblock #N`'s plain-clear path applies):

   ```
   ## Pipeline Escalation
   Cycle <n> already reviewed `<sha>` and the head has not moved, so no new review cycle was opened.
   Whatever is blocking this pull request is not visible to review or revision.
   <!-- port:escalation zero-diff <sha> -->
   ```

   then comment it, add `<labels.needsYou>` on top of `<labels.reviewing>`, and announce:

   > ⛔ #157's pull request is at `reviewing`, but cycle 7 already reviewed `cb2dc1a` and the head hasn't moved — a new cycle would grade the same diff. Marked `needs you` and commented. If a check on that SHA has since changed, say `unblock #157` and choose **Override review**; I'll dispatch one review against it.

**File contention gate (each tick, step 4, before dispatching `impl-agent`).** An `<labels.implementing>` item with no open pull request and no dispatch-log entry dispatches only when no single in-flight item's plan claims `concurrency.overlapThreshold` or more of the same non-shared files — counted per in-flight item, never pooled. Full background: `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "File contention".

1. **Build the occupied set.** Union the `` ```files ``` `` block from every `<labels.implementing>` issue's body and every `<labels.reviewing>` issue's body (both aliases carry `body` or are read from the issue — no extra round trip), each path tagged with the item number and its label, excluding any path in `concurrency.sharedFiles` — a `sharedFiles` path is still claimed by its plan, only never contended. Parse per the grammar in `FORMATS.md` → "Implementation plan": one path per non-blank line, the first whitespace-delimited token, a trailing `/` matching any path under it.
2. **Skip `SESSION REQUIRED` candidates** — those never dispatch here regardless (see Safety rails); they are never held either.
3. **Plan carries no `## Changes` file block** — dispatch **unchecked**, once per item per session. Warn:

   > ⚠️ #52's plan has no `## Changes` file block, so I can't check it for collisions — dispatching it unchecked.
4. **Depth at or above `concurrency.overlapThreshold` against one in-flight item's non-shared claims** → **hold**: do not dispatch — the item **keeps `<labels.implementing>`**, since holding is never a label and no label is ever added for it — and report every tick while it stays held, naming the depth:

   > ⏸️ **#52 held** — its plan and #67's (`reviewing`) both claim 2 files: `src/lib/auth.ts`, `src/lib/session.ts`. It dispatches automatically once #67's pull request merges or closes. Say `dispatch #52 anyway` to override.
5. **Below the threshold, or no overlap, after exclusions** → a survivor. Sort survivors ascending by how many *other survivors* they overlap at or above the threshold, and dispatch in that order, adding each dispatched survivor's claimed files to the occupied set as you go. When the exclusion list or the threshold is what changed the outcome, report it once at dispatch:

   > ▶️ Dispatching #52 despite overlapping #67 on `src/lib/registry.ts` (a `concurrency.sharedFiles` entry) — no contended files left, so this isn't a hold.

**Override taken ("dispatch #N anyway" / "force #N"):**

> ⚠️ Dispatching #52 despite the overlap with #67 on `src/lib/auth.ts`, at your instruction. Whichever lands second needs a rebase in that file, and it may be one `revise-agent` has to escalate.

**While draining, this gate computes nothing and reports nothing.**

**Liveness cross-check (each tick, step 5).** An in-flight label is a claim, never a heartbeat, and neither is its absence — a label is not evidence of liveness or of non-liveness. Call `TaskList` first, before reading anything else in this step, whether or not any set below is non-empty: the zero-agent case is exactly where a stall goes unnoticed. Take the in-flight items (`planning`, `implementing`, `reviewing`, `revising`, none carrying `<labels.needsYou>`) and match each against that `TaskList` result by the dispatch `description`, which the harness records verbatim (`"<stage> #<n>"`, where `<n>` is the item's own number — a pull request for `review`/`revise`). **`TaskList` reports live agents only:** a finished agent is absent from it, never present with a finished state, which is why every class below infers termination from absence. The log trusts only the current session's entries: an entry tagged with another session is never read as live and never proves a death.

**The tick report's Liveness clause is what makes the call checkable, not the sentence.** State the live agent count and each live agent's `description`. **The report renders each live agent as `<stage> #<ticket>`** per `SKILL.md` → "## Numbering" — **matching against `TaskList`'s result still uses the raw, unresolved `description`**. **A tick that reports on liveness without a `TaskList` call this tick has failed**, and an empty count is written as `**Liveness:** 0 agents live · no in-flight items` (see UX states), never omitted.

- **Matched, running** — nothing to do; it is genuinely mid-flight.
- **Current-session entry, `state: dispatched`, task gone, no hand-back processed** — the agent died. It is **re-dispatched once per item per session**: no label changes, a new entry replaces the old with `resets: 1`. Report:

  > ♻️ **Re-dispatching 2 lost agents** — impl #63, review #117. I dispatched both this session and neither has a live agent.
- **Died twice** (`resets: 1` and still unmatched) — add `<labels.needsYou>` with a one-line `## Pipeline Escalation`, never a second reset:

  > ⚠️ #63 died twice this session — marked `needs you`. Say `retry #63` for another attempt.
- **No current-session entry** (another session's entry, or none) — the label outlived its agent. Dispatch again from the label and write a current-session entry; the first sighting of an unexplained label is reported once, change-only, against `Orphans reported`:

  > ⚠️ **In flight with no live agent:** #66, #67 (`implementing`). A previous session or another cockpit dispatched these. Re-dispatching them.

  A `retry #N` clears the entry and dispatches fresh.

  Never reset `<labels.approved>` or an item carrying `<labels.needsYou>` — they are not in flight, and nothing above ever matches them.

  **A `SESSION REQUIRED` item at an in-flight label is never reported as a stall.** An item marked `SESSION REQUIRED` at its state is the operator's own `/port:implement` session, not a stalled dispatch, and it can never have a log entry (this cockpit never dispatches one):

  > 🧰 #512's pull request is `revising` under `SESSION REQUIRED` — that's your `/port:implement` session, not a stall.

- **Every in-flight item unmatched at once, and the most recent completion or error mentions a session limit** (a `"session limit"`/`"resets at"`-shaped message) — this is the **usage-limit** class, not ordinary stalling, and it takes precedence: no per-item re-dispatch above runs that tick. Mark each affected log entry `state: reset` so it re-dispatches after the limit, report the reset time verbatim from the message, and schedule the next wakeup for just after it — a small buffer past the reset, or the idle delay with a note if the time cannot be parsed. Never redispatch before it, and never substitute a different model to work around it.
- **`TaskList` cannot be correlated to numbers at all** (e.g. no `description` field surfaced) — report the in-flight set alongside the running-agent count and say the correlation is uncertain, rather than guessing which is which.

Full background: `${CLAUDE_PLUGIN_ROOT}/docs/RECOVERY.md` → "Liveness".

## Denial report

Each tick, as part of Housekeeping (step 6). The guard hook logs every `deny`, `miss`, and `gate-clear` decision it makes to **`.port/denials.log`**, one four-field tab-separated line each (format in `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Denial visibility"), append-only. **Read from an offset, never the whole file:** `.temp/tick-state.md`'s `Denials consumed` holds the line count already accounted for — Read `.port/denials.log` with `offset` set to that count **plus one**, since the Read tool's `offset` is a 1-indexed, inclusive start line; an empty result means no new lines, never re-scan from the top. Count only new lines whose decision field is `deny`. A `miss` line is **not a denial**, and a `gate-clear` line is **never a denial either** — it is the audit record of an authorised `<labels.needsYou>` removal, **or** an operator-named `<labels.approved>` removal (`revise #N`); never report it here. After reading, update `Denials consumed` to the new total line count.

If the new qualifying `deny` lines **cluster** — three or more new, or the same command repeated — report it once, e.g. *"⚠️ 4 stage-agent commands denied this tick (e.g. `printf … >` ×2) — the pipeline likely needs a permission or instruction change."* A `deny` line carrying a `session:` actor is **this session's own** rails firing, so report it separately even as a single occurrence. Do not act on either automatically; this is visibility. A few isolated stage-agent denials are normal and need no report. **A fresh session baselines silently** (Startup preflight step 8).

## Cycle cap (before every revise dispatch)

The `revising` alias in the same tick query already carries `reviews(first:30){ nodes { body } }` — count the entries whose `body` starts with `## Code Review` from that, no follow-up `gh pr view`. Note that a refresh consumes no review cycle — refresh mode posts no `## Code Review` comment, so a pull request bounced through the Refresh sweep any number of times never advances this counter. A `revising` item whose newest comment is `## Rebase required` is a refresh and skips the cap.

**The effective cap is `reviewCycleCap` plus any operator-granted cycles on this pull request.** Count, from the same alias's `comments(last:20){ nodes { body createdAt } }`, the comments whose `body` starts with `## Gate cleared` **and** contains the line `### Cycle grant` — one grant per such comment, never a separate counter (see "Gate clear" → "Grant one more cycle" in `SKILL.md`). A grant older than the last 20 comments stops counting, which fails toward escalating again, recoverable by another `unblock #N`.

**The cap is unconditional** — at or above the effective cap, escalate regardless of what the latest review found. Write the note to `.temp/escalation-<pr>.md` with the Write tool — its `## Pipeline Escalation` first line names the cycle count and the effective cap, keeping the marker substring `review cycles reached the cap of` verbatim (`<n> review cycles reached the cap of <effective cap> (<reviewCycleCap> + <grants> grant(s))`, dropping the parenthetical when there are no grants) and never claims findings are open — and ending with `<!-- port:escalation cycle-cap <headRefOid> -->` (skip the comment below when the newest `## Pipeline Escalation` already ends with it) — then

```bash
gh pr edit <pr-number> --repo <repo> --add-label "<labels.needsYou>"
gh pr comment <pr-number> --repo <repo> --body-file .temp/escalation-<pr>.md
```

and write the issue the same way, then notify the human. The item stays at `<labels.revising>`.

## Pacing

**Step 7 of every non-draining tick** (see Tick procedure) is calling `ScheduleWakeup` with prompt `/port:pipeline`, before `.temp/tick-state.md` is rewritten and before the tick report is written. The predicate is **will any item move without human action this tick?**

- **Yes** — an agent in flight, or a queued or state item about to dispatch → **floor, ~270 seconds, no backoff ever.** Reset `Cadence step` and `No-change ticks` to `0`.
- **No** — everything outstanding is `<labels.approved>` awaiting merge, a `<labels.needsYou>` gate, a held item, a `SESSION REQUIRED` item, or nothing at all → **advance the ladder one rung per consecutive no-change tick**, capped: `270 → 540 → 1080 → 1800`. Increment `No-change ticks` and `Cadence step` in `.temp/tick-state.md`.

**Reset to the floor immediately on any observed change** — a new `<labels.port>` item, a merge, a completion, a gate answered, or the resumed-after-a-gap condition (Tick procedure, step 0.5). The reset is unconditional.

**Never stop — a stopped cockpit is the only dispatcher, and a `<labels.port>` label applied while it is silent would never be picked up.** Draining is the operator's own off-switch (see Stop controls), and nothing else should mimic it. The usage-limit carve-out (wake just after the reported reset time) overrides the ladder when it fires. **One explicit carve-out to "Never stop":** `SKILL.md` → Tick procedure's own ownership re-read schedules no wakeup at all when the verdict turns `app` or `unreadable` — the session ends outright rather than holding the ladder.

**The idle path is where the `ScheduleWakeup` call gets skipped, and it is the path that matters most.** With nothing in flight there are no agent completions to wake the session, so the scheduled wakeup is the *only* thing that catches a human applying a label on GitHub. An idle tick that ends in prose instead of the `ScheduleWakeup` call never ticks again — silently, and after telling the human it would.

**Self-check, every non-draining tick:** before ending the turn, confirm **both** `ScheduleWakeup` **and** `TaskList` were actually called this tick. If either was not, make that call now — do not write the closing line, or the Liveness clause it accompanies, first and let the sentence stand in for the call. **Carve-out:** this self-check applies to ticks, not to a refused or stopped start.

Close every non-draining tick's report with the delay you actually scheduled: `**Next tick:** ~1800s (scheduled)` or `**Next tick:** ~270s (scheduled)`, and the first tick each rung is newly reached, append the **Backing off** UX state's clause naming what is still outstanding. While draining, step 7 is skipped entirely (see Stop controls) and the closing line reads `**Next tick:** none — draining. Say "resume" to restart ticking.`

Background-agent completions wake this session automatically in between ticks; the scheduled wakeup is only the fallback that catches everything else. On every wakeup, run the tick procedure again.

**Worst-case pickup latency for a human label change rises from 4.5 to 30 minutes** in the fully-idle, fully-backed-off state, and only there — nothing can move without you at that point, and the moment you say anything or apply the label that unblocks it, the next tick resets to the floor. Not a stall.
