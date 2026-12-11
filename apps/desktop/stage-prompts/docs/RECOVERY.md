# Escalation, liveness, rebase conflicts, and recovery

Read alongside `PIPELINE.md`, not a standalone component — moved byte-identical out of it (#181). What the pipeline does when something goes wrong, and what the human does about it.

## Escalation

- **Review and revise not converging** — before each revise dispatch the cockpit counts `## Code Review` comments; at the effective cap (`reviewCycleCap` plus any `### Cycle grant` comments on that pull request — see `PIPELINE.md` → "Raising `reviewCycleCap` vs. granting one ticket an extra cycle"), **unconditional** — whatever the latest verdict said — it labels `needs human`, comments, and stops dispatching for that item. `unblock #N` can grant this one pull request a single extra cycle instead of raising the cap repo-wide; see "Gate clear" below.
- **A clean review keeps not merging** — before each `readyForReview` dispatch the cockpit compares the newest `## Code Review`'s `commit.oid` against the current `headRefOid`; equal, with no newer `## Gate cleared` or `needs human` label event, means a review would grade a diff it already graded, so it labels `needs human` and comments instead of opening a redundant cycle. See `## Check evidence` → "Zero-diff review".
- **Implementation blocker** — `impl-agent` comments `## Blocker`, labels `blocked`, and calls `report_blocked`; the cockpit relays and resumes the same agent with the human's decision.
- **Rebase conflict during revision** — `revise-agent` resolves everything inferrable and escalates only the genuinely ambiguous hunks as numbered decision requests; it aborts the whole rebase, comments `## Pipeline Escalation`, and labels `needs human` whenever any hunk is ambiguous or on the never-touch list. `unblock #N` relays the options and re-dispatches with the operator's selections.
- **Plan questions** — `plan-agent` never guesses: it calls `ask_human` and the answer comes back inside the same turn.
- **No verdict formed while checks are pending** — `review-agent` waits, bounded, for every check on the head commit to conclude before posting; a timeout is `blocked — checks pending`, never a pass. See `## Check evidence`.
- **A check goes red after approval** — the cockpit, or the app while it holds dispatch, re-verifies every `<labels.approved>` pull request each tick and, under the sole carve-out in `## Check evidence`, routes it back to `<labels.needsRevision>` with `## Approval withdrawn` naming the check.
- **Stalled or usage-limited agent** — an in-flight label with no live `TaskList` entry means the agent crashed or hit a usage limit, not that work is proceeding; see "Liveness" for how the cockpit tells the two apart and responds.
- **A pull request cannot be reviewed against a diff CI never validated** — the cockpit reads `mergeable` at the dispatch gate and at the approved re-verify, and `review-agent` reads it again at its own exit; `CONFLICTING` forms no verdict, dispatches no review, and adds `<labels.refreshBranch>` with `## Rebase required` instead — see "Branch refresh". This is a routine reroute, not a human escalation; the two genuine escalations a refresh can reach are listed next.
- **A refresh isn't converging** — a pull request's head SHA still reads `CONFLICTING` after this session already refreshed it once, or it has been refreshed `3` consecutive times and still conflicts: the cockpit, or the app while it holds dispatch, escalates to `<labels.needsHuman>` rather than refreshing it again. See "Branch refresh" and `pipeline/SKILL.md` for the exact bounds.
- **A ticket exceeds its dispatch budget** — *(`commands.budget`)* a per-ticket `budget.wallClockMinutes` ceiling on cumulative agent wall-clock, the shape `reviewCycleCap` already uses; at or over it, `dispatch` returns `exceeded` and the cockpit escalates to `<labels.needsHuman>` instead of dispatching. The ledger lives on the issue as a `## Pipeline Cost` comment the script owns; an unreadable ledger holds dispatch one tick then dispatches anyway on a second consecutive failure, and a row closed without confirming a graceful finish is marked `lost` and counted anyway.

### Liveness

An in-flight label is a claim, not a heartbeat — nothing about it tells the cockpit whether an agent is still running. **`TaskList` is called every tick, unconditionally; a tick that reports on liveness without a `TaskList` call this tick has failed.** The call happens whether or not anything is in flight — an empty in-flight set is exactly the case where a stall is invisible, so it is never a reason to skip the call. **A label is not evidence of liveness or of non-liveness** — an in-flight label never proves an agent is alive (it may have crashed), and a terminal or absent label never proves one is dead (a completion notice can arrive before the label swap lands, or the cockpit's own view of labels can be stale). `TaskList` is the only evidence either direction.

Every tick, the cockpit queries the in-flight labels (`planning`, `in progress`, `reviewing`, `revising`, and `refreshing`) and cross-checks the result against that `TaskList` call, matching entries by the dispatch `description` (`"<stage> #<n>"`). Four termination classes distinguish what a completed or vanished agent means:

| Class | Signature | Response |
| --- | --- | --- |
| **Completed** | Agent finished normally, final message available | Relay its message per the relay loop; the labels it set drive the next tick |
| **Failed** | Agent errored before finishing | Item stays at its in-flight label with no matching `TaskList` entry — see the two classes below |
| **Stopped / killed** | Operator ran `stop #N`/`halt`, or `TaskStop` | Label already reset to trigger by the stop command; nothing further to report |
| **Usage limit** | A `session limit` message, typically across every in-flight agent at once | Takes precedence over the two classes below: do not redispatch and do not change models; reset each affected item's in-flight label to its trigger label (one `gh` call per item), report the reset time verbatim, and schedule the next wakeup just after it |

**An in-flight item with no live `TaskList` entry splits into exactly two classes, proven by this session's own dispatch log (`.temp/dispatch-log.md`, written fresh at startup and rewritten at every dispatch and every liveness transition) — never by guessing from how long it has sat there:**

| Class | Proof | Response |
| --- | --- | --- |
| **Dispatched this session, now dead** | The log carries a row for the item | **Provably dead — safe to auto-reset.** First unmatched tick: mark the row `suspect`, report, change nothing. Still unmatched the tick after: reset the label to its trigger (batched by current→trigger pair, one `gh` call per group, re-queried to confirm), mark the row `reset`. **At most one automatic reset per item per session** (the log's `Resets` column) — a crash loop reports instead of burning the session. |
| **No dispatch record** | The log carries no row — a prior session's work, or another cockpit's | **This cockpit cannot prove anything about it — report-only, forever.** Never reset it automatically; a restarted cockpit's fresh (empty) dispatch log must not stampede a co-operator's live agents back to their trigger labels. `retry #N` is the human's route. |

Reset is never immediate: the one-tick `suspect` debounce, the dispatch-log requirement, and the once-per-session cap are three independent guards against the one real risk — resetting an item whose agent is actually still alive, which would double-dispatch against one branch. Every failure direction points toward report-only. A reset item redispatches on the **next** tick (dispatch is step 4, liveness is step 5, in that order), never the same one. Never reset `<labels.approved>` or `<labels.needsHuman>` — they are not in-flight labels. A `SESSION REQUIRED` item at an in-flight label is never reported as a stall — it is the operator's own `/port:implement` session, and it can never carry a dispatch-log row by construction.

The log itself is a gitignored `.temp/dispatch-log.md`, overwritten fresh at startup — the overwrite alone is what scopes it to one session, no clock or session ID needed. A file whose header names a different repository is treated as absent. Two cockpits sharing one checkout clobber each other's copy, which degrades both to report-only — the safe direction, never a false reset.

If `TaskList` cannot be correlated to numbers at all, report the in-flight set alongside the running-agent count and say the match is uncertain rather than guessing which is which.

### Rebase conflict protocol (`revise-agent`)

When `git rebase origin/<base>` hits conflicts, `revise-agent` is biased **toward resolving**: it resolves everything inferrable and escalates only what is genuinely ambiguous, as a set of concrete decisions rather than a narrated dump. **Atomicity and preservation are separate properties.** Atomicity is unchanged — abort the **entire** rebase on any ambiguity, and never push a half-rebased branch. What must never be discarded is the *classification* itself: it is deterministic, so the auto-resolved set is re-derived identically on the next attempt, and the escalation records it so the operator can see what will be reapplied.

This applies **unchanged in refresh mode**: a conflict is a real blocker and still escalates, while quota alone never does.

0. **Squash first on conflict** — when the rebase pauses on a conflict and `git rev-list --count <upstream>..HEAD` is above 1, where `<upstream>` is `stack.upstream` when the `--onto` path was taken and otherwise the output of `git merge-base origin/<base> HEAD`: run `git rebase --abort`, then `git reset --soft <upstream>`, commit once with a file-based message (subject `<key> squash branch before rebase`, one `Squashed: <subject>` line per original commit, checked with `check_artifact` like every commit), and re-run the same rebase command. Every conflict now surfaces in one pause, so steps 1–5 classify, escalate or apply them all at once: decisions are keyed to hunks of the whole branch, not of one replayed commit.
1. **Inspect** — `git diff --name-only --diff-filter=U` lists conflicted files. Read the conflict markers with Grep or Read.
2. **Classify each conflict:**

   | Auto-resolvable ✓ | Escalate ✗ |
   | --- | --- |
   | Both sides' changes are in clearly separate, non-overlapping line ranges | Both sides modified the same function body, expression, or schema field |
   | Generated files and lockfiles | Database migration files — never auto-resolve a migration |
   | Each side added a different import or export, with no line overlap | Type definitions or constants where both sides changed the same key |
   | The other side made a whitespace or formatting-only change in our area | Logic changes on the same lines from both sides |
   | One side deleted a block entirely that the other did not touch | Any conflict where accepting one side would silently drop the other's logic |
   | Both sides append distinct entries to the same list, set, or table → **take the union** | — |
   | Both sides add distinct sections or rows under the same heading → **keep both, in a deterministic order** (base's first, then ours) | — |
   | One side restructures a block the other only added to → **apply the addition inside the new structure** | — |

   **The never-auto-resolve list is unchanged**: `sessionRequiredPaths`, database migration files, and environment or build configuration always escalate, however simple the diff looks — and any conflict where accepting one side would silently drop the other's logic escalates regardless of which row it otherwise resembles.

3. **If all are auto-resolvable** — resolve each with Edit or Write, removing every conflict marker, then `git add "<path>"` (quoted), then `git -c core.editor=true rebase --continue` (never a bare `--continue`, which may open an editor). For a lockfile, prefer taking the base's version and regenerating over hand-merging. A rebase may pause repeatedly — re-run this protocol at each pause. In the commit body, list each resolved file and the strategy used.
4. **If any is ambiguous** — `git rebase --abort` immediately (abort the whole rebase; never leave a half-rebased state). Comment `## Pipeline Escalation`: a one-line summary (`<k> conflicts — <a> resolved automatically, <b> need a decision`), an `### Auto-resolved (reapplied on the next attempt)` list of `` `path` — <strategy> ``, then one `### D<n> — \`path\`` block per ambiguous hunk — **not** a raw conflict-marker dump — containing what each side (**ours**/**theirs**) is trying to achieve in one line each, a two-or-three-row options table with `Keeps`/`Loses` columns (typically **A take ours** · **B take theirs** · **C** a specific described combination), and a bolded `**Recommendation: <letter>** — <reason>`. Every ambiguous hunk gets its own block with exactly one path in its heading — never group several files into one decision, even when they share a resolution; port can't read a grouped block and the operator can't clear the gate. IDs are `D1..Dn`, restarting at `D1` in each escalation comment. Then label `needs human` and stop — the operator picks a direction with `unblock #N`, never edits a file themselves.
5. **On the next attempt** — read the newest `## Gate cleared` comment (if newer than the newest `## Pipeline Escalation`) for its `### Rebase decisions` lines (`` - D<n> `path` — **<letter> <label>** ``) and apply each recorded decision to its matching hunk alongside every auto-resolvable one, in a single pass. A decision whose hunk no longer exists (the base moved again) is dropped and noted in the commit body; a **new** ambiguous hunk with no recorded decision escalates again with fresh `D1..Dn` IDs.

### Resume protocol (`impl-agent`)

What a retried `impl-agent` dispatch resumes from instead of an empty worktree, since a killed run (most often a usage-limit cutoff mid-checklist, not `maxTurns`) previously discarded every commit along with the ephemeral worktree (#254).

**The three-way lookup outcome (Pre-flight).** `git ls-remote --heads origin "N-*"` matches on the `N-` prefix alone, never a full slug — the slug is model-generated, so two attempts never agree on one. Exactly one match is the **adopted branch**; zero matches is a fresh start; two or more is also a fresh start, with every match named in the final message so the operator can see the orphans and delete the stale one.

**The checkpoint-push rule (step 3).** A fresh branch's slug is derived once, at the first commit's push, and never re-derived; every push after reuses it. An adopted branch pushes with `--force-with-lease` on every commit, since the rebase already rewrote its history and the lease is also what stops a second agent clobbering a branch it never read. The final push in step 6 is the same idiom, one more time, after every configured check has passed.

**The tree-is-authoritative derivation rule (step 3, adopted branch only).** A commit subject on the adopted branch is a map of where to look, never proof of what is done — `impl-agent` reads the actual tree with Read and Grep before ticking any checklist item as already landed. An unverifiable item counts as not done and is re-applied after reading its target region first, so a re-application is a no-op rather than a duplicate.

**The governing failure direction, stated once for the whole protocol:** every failure in the resume path degrades to a fresh start. Resume is an optimisation, never a correctness dependency — an ambiguous rebase conflict abandons the adopted branch and starts fresh rather than escalating to a human (unlike a revision, re-implementing is always a valid outcome here), and a wrongly-skipped checklist item is a worse failure than a wrongly-redone one, so the derivation rule above fails toward redoing.

**One adopter-visible cost.** A repository whose CI runs `on: push` for every branch, not only `<integration>`/`<production>`, now runs it on every intermediate checkpoint commit, not only the final push. Nothing gates on those runs — no pull request exists yet, and the final push supersedes them — but it is real spend, worth knowing about rather than discovering later.

## Stopping and draining

The pipeline runs autonomously once started; these cockpit commands are the clean off-switch:

- **`drain` / `pause`** — finish in-flight work, start nothing new (stops dispatch **and** wakeups). **`resume`** restarts ticking.
- **`stop #N`** — halt one item: drop its trigger label and `TaskStop` its in-flight agent, resetting the label so it can be retried.
- **`stop` / `halt`** — drain, `TaskStop` all running agents, and reset their labels.
- **`unblock #N`** — the **only** route off `<labels.needsHuman>`. `#N` is the **ticket** number (the pull request's own number still works too, #281) — the cockpit resolves either to the pull request at `<labels.needsHuman>` and clears it by branch or by number accordingly. Not a variant of `retry`/`resume`: those re-apply a trigger for an in-flight label and never touch this gate. `unblock` reads the escalation comment, asks which way to route (back to revision or back to review), comments the clear onto the pull request, then swaps the label — the guard hook denies the same removal from any other route, so this command is the one place it succeeds.

Closing the cockpit session also halts dispatch, since it is the only dispatcher, but cuts off in-flight agents mid-run — prefer `drain` for a graceful stop.

## Recovery runbook

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Unknown skill: port:init` right after installing | The session resolved its plugins at startup, before the install | Start a new session in the same directory — the install itself is fine |
| Item stuck in an in-flight label with no agent running | Agent crashed or the session closed mid-flight | `retry #N` in the cockpit, or re-apply the trigger label |
| A branch named `<n>-…` exists with no open pull request | Normal — a prior `impl-agent` attempt pushed a checkpoint and then died | The next `retry #N` adopts it automatically (see "Resume protocol") — nothing to do |
| Two or more branches named `<n>-…` exist with no open pull request | Two prior attempts both pushed checkpoints under the same issue | `impl-agent` starts fresh and names both in its final message — delete the stale one to let the next retry adopt cleanly |
| A local `<n>-…` branch is left after a stage handed back | It holds commits that aren't on origin, so the desktop application kept it rather than lose them | Push it, or delete it once you've checked nothing there is needed |
| A stage launch fails: branch is checked out in another worktree | An interrupted stage still holds that branch | Restart or Resume the interrupted stage holding it |
| A retried `impl-agent` reports it abandoned an adopted branch and started fresh | Its rebase onto `<integration>` hit an ambiguous conflict | Expected, not an escalation — re-implementing is always a valid outcome for this stage; no human decision needed |
| Nothing dispatches for an item | It has no trigger label (paused, in-flight, or gated) | `status` shows where it is; `resume #N` re-applies the right trigger |
| Nothing dispatches **and** `status` does not list it at all | It is unassigned, or owned by another operator — queries are assignee-filtered | The tick's unowned sweep reports it; claim it with `work on #N` |
| An item sits at a trigger label and nothing dispatches | Its marker slot holds `SESSION REQUIRED` (see "Detection") — the cockpit never dispatches those | Open a named session and run `/port:implement <n>` |
| An item sits at `plan approved` and nothing dispatches, and its marker slot holds no `SESSION REQUIRED` marker | It is held behind an in-flight item whose plan claims `concurrency.overlapThreshold` or more of its non-`sharedFiles` paths | The tick's held line names the blocker, the contended paths, and their count; `dispatch #N anyway` overrides |
| No check runs at all on a new push, while the deployment still runs | The pull request conflicts with its base, so GitHub cannot build the merge ref that `pull_request` workflows run against | `gh pr view <n> --json mergeable` reports `CONFLICTING`. The cockpit labels it `refresh branch` automatically next tick, or force it now with `refresh #N` |
| The approval check shows **Skipped** on a pipeline pull request | It is missing the `claude` label, so the gate is inactive | Add the label; the `labeled` event re-evaluates the job condition |
| Untracked directories accumulating beside `.claude/worktrees/` entries (a *registered* worktree for a finished item is reclaimed automatically — see "Worktree lifecycle") | `git worktree remove`, the harness's or an older reclaimer's, de-registers before it finishes deleting the files | Run **`/port:worktree-clean`** from the main checkout — it purges each `orphan-dir` through the script, which works on every OS |
| A worktree the cockpit reports `locked`, with no in-flight item behind it | A human or the harness locked it deliberately; the reclaimer never auto-unlocks | The report names the exact `git worktree unlock "<path>"` command, or run `/port:worktree-clean`, which unlocks after confirmation |
| A session prints a different commit than `git rev-parse --short HEAD` in this checkout, or warns that two install records share a commit | An install performed from inside a managed worktree — every install scope shares one `installPath` | Reinstall from the main checkout; see "Why background dispatch needs care" → install policy |
| `cache/port/port/<version>/` directories keep accumulating, older than the documented 14-day sweep | A `local`/`project`-scope install record is keyed by a `projectPath` that was since deleted or moved — the record still pins its version, and no `.orphaned_at` marker is ever written for it, so the sweep never fires | Run `/port:plugin-cache-clean` — machine-wide, not per-repository |
| Cockpit sits idle and never ticks again | A tick ended without calling `ScheduleWakeup` — the closing line was narrated instead of the call being made | Say anything to it to force a tick; the tick's closing line is only trustworthy once it is the record of a real `ScheduleWakeup` call |
| An agent stopped with `report_blocked` or hit `maxTurns` | A clean stop by design, not a crash | Resolve the blocker, or widen scope or permissions, then `retry #N` |
| A stage misbehaved and you want to run it by hand | — | Mention the subagent directly, or run a whole session as it |
| Cockpit session closed | All state is in labels | Start `/port:pipeline` again; it resumes from the labels |
| Labels changed manually on GitHub | Fine — labels are the source of truth | The next tick acts on whatever the labels say |
| A permission change was merged but agents still hit denials | A worktree carries the *committed* settings | Confirm it merged to `<integration>`; agents pick it up on their next fresh worktree |
| `/port:pipeline` refuses to start | The checked-out branch carries no `.claude/port.config.json`, or no `permissions.allow` | Check out the branch the harness was installed on, or run `/port:init` on this one |
| A plugin was installed and merged, but agents behave as if it is absent | Merging declares a plugin, it does not install one | Update the main checkout, refresh the machine's plugin install, restart the cockpit |
| An item parked at an in-flight label, this session dispatched it, and no matching `TaskList` entry | The dispatched agent failed or the session closed mid-flight | The liveness cross-check reports it **suspect**, then auto-resets it to its trigger label the tick after — `retry #N` works too, immediately |
| An item parked at an in-flight label with no matching `TaskList` entry, and this session's dispatch log has no row for it | A prior session's (or another cockpit's) work — this session cannot prove it is dead | Reported when the set changes, then carried as one closing-line clause, never touched automatically; `retry #N` resets it by hand |
| An item carries two role-bearing labels at once (e.g. `plan approved` + `pr opened`, or `reviewing` + `revising`) | A stage's compare-and-swap missed a stale write, or two writers raced (#209) | The tick's reconcile report names it every tick it persists; it is excluded from every dispatch, gate, and write until fixed — remove the wrong label on GitHub and the next tick resumes it normally. Never `retry #N` on one — that would add a third label |
| An issue has more than one open pull request | Two implementation attempts both landed, or #209's Route 1 (a re-run over already-implemented work) | The tick's duplicate-pull-request report names both; close the one you don't want — nothing here picks automatically |
| An item was auto-reset once and stalls again in the same session | The once-per-session cap held — a crash loop reports rather than resetting forever | `retry #N` for another attempt; restarting the cockpit clears the cap (fresh dispatch log) |
| Every dispatched agent failed at once, all reporting a session-limit message | The operator's usage window was exhausted | The cockpit parks each affected item back at its trigger label and schedules the next wakeup just after the reported reset time; nothing to retry manually |
| The cockpit says a gate clear was denied | Correct behaviour — the guard hook denies removing `<labels.needsHuman>` unless an operator instruction just named that item | Say `unblock #N` if you actually mean to clear it |
| The cockpit says a branch checkout was denied | Correct behaviour (#216) — the guard hook denies `git checkout`/`git switch` from a session that has invoked the cockpit skill, so its own startup refusal can't be escaped by switching branches | Follow the preflight's hard-stop message: check out a branch that carries the config, or run `/port:init` |
| The cockpit won't start: it reports "port-desktop runs this repo" and schedules no wakeup | `.port/cockpit.json`'s verdict is `app` — the desktop app owns this checkout (#331) | Pause the repo in the app, which releases ownership, then run `/port:pipeline` again |
| The app shows a repository as run by your terminal cockpit and won't dispatch it | `.port/cockpit.json` names the terminal cockpit as owner — the app shows the board read-only while that holds | Stop `/port:pipeline` there and use **Take over** in the app, or delete `.port/cockpit.json` if the terminal cockpit is gone |
| Nothing answers an item at `plan review`, or an `Agent` call was denied — every tick, no `AskUserQuestion`, no label swap, no dispatch | `.port/cockpit.json`'s verdict is `app` or `unreadable` — the cockpit stands down from every write while that holds (#331) | Pause the repo in the app, or fix/delete `.port/cockpit.json`, to take the checkout back — see `PIPELINE.md` → "Cockpit ownership" |
| A batch label change moved only some of the items | A partial application — the same failure mode a shell loop used to hide | The re-query the cockpit runs after every multi-item change reports exactly which one did not move; re-issue for the remainder |
| A pull request was approved and then moved back to `needs revision` | A check on it went red after approval, or you said `revise #N` | The `## Approval withdrawn` comment names the check, or the `## Changes requested` comment is the record of what you asked for; revision dispatches this tick either way |
| The cockpit won't send an approved pull request back to revision | No change was stated, the pull request wasn't named, a refresh is running, or the review cycle cap is already reached | Say `revise #N: <the change>` — naming both the pull request and the change is what authorises the removal |
| An approved pull request gained `refresh branch` and stayed `approved` | `mergeable` reads `CONFLICTING`; a clean rebase doesn't change the diff that was approved | The `## Rebase required` comment names why; `revise-agent` refreshes it and, only if it actually had to resolve a conflict, withdraws the approval itself |
| `review-agent` stopped without a verdict | Checks never concluded within the bounded wait | The pull request is at `<labels.needsHuman>`; `unblock #N` is the route |
| A pull request at `ready for review` never gets reviewed, and the cockpit reports it conflicting | `mergeable` reads `CONFLICTING` — GitHub never ran checks on this diff | The cockpit removes `ready for review`, posts `## Rebase required`, and adds `refresh branch` — refresh is the only trigger while it runs (#494); `revise-agent` rebases, pushes, and restores a trigger automatically once it exits |
| A pull request carries `claude` and nothing else | A stage exited refresh mode (or crashed mid-swap) without leaving a trigger behind (#494) | Wait one tick for the stranded-pull-request sweep to restore the last trigger it can read from the label timeline, or re-add the last trigger by hand |
| A pull request bounced through review cleanly `reviewCycleCap` times without ever merging | The cap is unconditional — it fires whatever the latest verdict said, not only when findings are still open | The pull request is at `<labels.needsHuman>`; `unblock #N` picks a route, including **Grant one more cycle** for this pull request only |
| An operator wants more than one extra revision cycle on a ticket that keeps hitting the cap | Each `unblock #N` grant is one-shot — it raises the effective cap by exactly one, consumed by the next revision pass | Run `unblock #N` again after the next cap hit; raising `reviewCycleCap` itself affects every ticket, not just this one |
| A pull request at `ready for review` never gets reviewed, and the cockpit says the head was already reviewed | The zero-diff gate — the newest `## Code Review`'s `commit.oid` equals the current `headRefOid`, so a new review would grade the same diff | `unblock #N` → **Override review** authorizes exactly one more review against this head |
| A pull request sits at `ready for review` and the cockpit says it is held waiting on a check | The zero-diff gate's check-only hold — the newest review blocked only on named checks, and one is still running or red inside the 120-minute window | `revise-agent` already re-ran it once. If it is red again, it is likely a real or recurring failure: re-run it on GitHub once more, or let the window lapse and decide at `needs human` |
| A tick reports "the tick query failed" and does nothing else | The single collapsed `gh api graphql` call returned no `data` — a **blind tick** | Correct, conservative behaviour, not a bug: nothing was dispatched, no label moved, and a wakeup was still scheduled at the pacing floor. It self-heals next tick if the transient cause clears |
| A tick reports one label's set as "returned N of M items" | A GraphQL connection's `totalCount` exceeded its `nodes` length — that set is **truncated, not complete** | The cockpit already acted only on what it received; nothing to fix unless the true set size needs a larger `first:` in `.temp/tick-query.graphql` |
| The cockpit opens with "Resumed after a gap" | The session was closed or stalled long enough that the elapsed time materially overshoots what was last scheduled | Expected after any real gap — it treats the tick as changed and polls at the floor once, since items may have moved unattended while it was gone |
| The cockpit's closing line shows a delay above 270s while an item still needs a human | The pacing ladder backed off because nothing was going to move without the human anyway | Not a stall — say what you need to say (approve a plan, `unblock #N`, merge) and the next tick resets to the floor the moment it sees the change |
| The cockpit warns it is N commits behind | Expected after any merge to `<integration>` (or the marketplace `ref`) this session — the running copy predates it | Nothing is broken meanwhile; refresh the machine's plugin install and restart the session to load it |
| The cockpit warns two install records share one cache path | An install performed from a second scope (or from inside a worktree) repointed the shared `installPath` | Re-install from the main checkout so the record this session resolves matches what you intended |

## Reading current state without the cockpit

```bash
gh issue list --repo <repo> --label "plan review"
gh issue list --repo <repo> --label "blocked"
gh pr list --repo <repo> --label "approved"
gh pr list --repo <repo> --label "needs human"
```

These are deliberately **unfiltered** — a global view across all operators, unlike the cockpit's `--assignee "@me"` ticks. Add `--assignee "<login>"` for one operator's slice, or `--search "no:assignee"` to find unowned items.
