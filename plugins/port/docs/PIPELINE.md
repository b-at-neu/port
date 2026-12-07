# Agent Pipeline

This plugin takes GitHub issues from idea to merge-ready pull request with minimal human intervention. A `/port:pipeline` session is the human's cockpit: it polls GitHub, dispatches background stage subagents, relays their questions, and applies every label. Humans converse; they never run `gh` commands. Each operator runs their own cockpit, and every query is scoped to that operator's assigned items (see "Multi-operator partitioning"). For the terminal cockpit, GitHub labels are the durable state machine; the desktop app keeps state in its own store and labels only mirror it (`STATE.md`).

**This document is the single source of truth for the operating rules, label lifecycle, permission model, and output formats.** Every stage agent reads it before working and restates only the rules unique to itself.

Agents and skills reference it as `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md`, which resolves to the plugin's installed location. Other plugin paths below (`agents/`, `skills/`, `templates/`, `tools/`, `data/`) are relative to that same root.

**Companions**, read alongside this hub, in the same `docs/` directory:

| File | Holds |
| --- | --- |
| `FORMATS.md` | Output formats — writing style, the implementation plan, reviews and revisions, approval withdrawn, rebase required, the pull request description, commit messages |
| `STATE.md` | Pipeline state in the app — the store, the mirror, the seven labels, `labels`/`states`, `appOnly`, which label reads are allowed, the legacy terminal cockpit |
| `LINEAR.md` | Linear tickets — configuration, the encrypted key, the states and labels port writes, the setup check, the automations advice, linking |
| `RECOVERY.md` | Escalation, Liveness, the Rebase conflict protocol, Stopping and draining, the Recovery runbook, reading current state without the cockpit |

## Configuration

Everything repository-specific lives in `.claude/port.config.json`, committed alongside the repository’s Claude settings, so it is reviewable in pull requests. Field reference: the `$schema` URL that `templates/port.config.json` already carries.

**How each agent reads it depends on its worktree.** `plan-agent` and `review-agent` run without `isolation: worktree`, so `.claude/port.config.json` is on disk and they read it with the Read tool. `impl-agent` and `revise-agent` run under `isolation: worktree`, whose initial checkout is **not trustworthy** — confirmed by direct inspection, it can land on an unrelated, stale ref (`origin/main`, pinned to a commit predating this repository's `.claude/` directory) rather than the repository's actual default branch, regardless of what `branches.integration` says. Reading local `HEAD` there fails exactly like a missing file. Both agents instead resolve the remote's real default branch live (`git remote set-head origin --auto`), fetch it, and read `git show origin/HEAD:.claude/port.config.json` — the committed blob out of the object store, independent of whatever the worktree happened to check out. `/port:implement`'s own worktrees are a full `git worktree add … origin/<integration>` and do carry `.claude/` on disk, so that skill's session reads it with the Read tool as usual.

**This means the repository's default branch must itself carry a current `.claude/port.config.json`.** It is the only ref `impl-agent` and `revise-agent` can resolve before they have read any config at all — they cannot ask `branches.integration` which branch to read, because that field lives in the config they have not read yet. The practical consequence: a config change merged only to `<integration>` does not reach these two agents until it also reaches the default branch, whether directly or through the repository's normal release flow — in a single-branch repository (`<production>` null) the default branch **is** `<integration>`, so that lag collapses to zero. A repository whose default branch lacks `.claude/port.config.json` entirely is reported as unmanaged, and dispatch halts.

Throughout this document:

| Placeholder | Means |
| --- | --- |
| `<repo>` | `repo` — the `owner/name` every `gh` call is scoped to |
| `<integration>` | `branches.integration` — what feature pull requests target |
| `<production>` | `branches.production` — what releases promote to; null in a single-branch repository, where there is no release flow |

Label names are written as their defaults (`ready`, `plan review`, …). A repository may rename any of them through `labels` and `states` (an app-only repository: see `STATE.md`), in which case the renamed string is what agents read and write.

**One section is an optional subsystem**, marked at its heading and inert when its flag is false: "CI merge gate" (`modules.approvalGate`). When the module is off, its labels are never created, its queries never run, and the agents carry no instructions about it.

## CLAUDE.md overrides

`commands.*` and `extraAllow` stay schema-only, no exception — the permission surface the guard hook allowlists stage-agent Bash calls from. Every other `.claude/port.config.json`-governed category — `labels`, `branches`, `sessionRequiredPaths`, `modules`, `models`, `reviewCycleCap`, `concurrency`, and check dispositions (below) — is overridable through one delimited block in a repository's **own root `CLAUDE.md`** (never `~/.claude/CLAUDE.md`, never a nested one) when its stated convention contradicts the port default. Every agent resolves the **effective configuration** this way, never `.claude/port.config.json` alone.

**The block**, at most one per file — a second is refused, never merged:

```
<!-- port-overrides:begin -->
```port-overrides
checks.deploy-preview = infrastructure  # org preview-DB pool; red at capacity, no code change fixes it
reviewCycleCap = 3                      # we converge in three or it needs a human
sessionRequiredPaths += infra/**        # terraform is operator-only here
```
<!-- port-overrides:end -->
```

**Grammar**, one entry per non-blank line: split on the first ` = ` or ` += `; everything left is the dotted path, trimmed, everything right is the value then the reason after the first ` # `. **A reason is required** — an undocumented override is what this mechanism forbids. `+=` is legal only for `sessionRequiredPaths` and `concurrency.sharedFiles`, and only ever appends; neither can be narrowed. No globs on the left-hand side.

**Categories**: `checks.<rollup check name>` (`blocking`, the default, or `infrastructure`) · `labels.<key>` · `states.<key>` · `branches.integration`/`branches.production` · `models.<plan|impl|review|revise>` · `modules.<approvalGate|release|scope>` · `reviewCycleCap` · `concurrency.overlapThreshold` · `concurrency.sharedFiles` (`+=` only) · `sessionRequiredPaths` (`+=` only). **`commands.*` and `extraAllow` are the sole non-overridable exception**, refused by name; every other schema key (`repo`, `tracker`, `docs.*`, `release.*`, `budget.*`) is refused as simply not overridable. An app-only repository (`appOnly` in its config) takes `labels.port|needsYou` and `states.*`; every other repository takes the legacy `labels.*` keys and refuses `states.*`. Coding and quality standards stay prose, governed by `standards-precedence` — not enumerable, so no parsed entry.

**Fails closed on the entry, open on the run.** A line that fails to parse, names a non-overridable or unknown path, carries a bad value type, uses `+=` where it is not allowed, or omits its reason is refused: the port value stands for that one entry, the refusal is reported, and nothing else in the block is affected. An absent block reports nothing at all — every category behaves byte-identically to today.

**Never silent.** Every applied override is named wherever the pipeline reports state — the cockpit's startup preflight, a review body, `run-start`, the desktop app's own repository card (#300) — with the port default it replaced and `CLAUDE.md` as the source. `/port:init` reconciles a repository's pre-existing conventions against the port defaults at import time and writes each contradiction into the block with its own stated reason, so nothing is negotiated in prose (#121, #125).

## Quick start

```
claude          # open a session (haiku recommended for the cockpit)
/port:pipeline  # start the cockpit
```

Then talk to it: `work on #142` · `scope out a notifications feature` · `status` · `pause #142` · `retry #142` · `unblock #142` · `drain` · `resume` · `stop #142`.

## The flows

### Major feature

| Step | You (in the cockpit) | Behind the scenes |
| --- | --- | --- |
| 1. Describe | "scope out X" — short conversation | `/port:scope` creates the epic and sub-tickets, linked and dependency-ordered |
| 2. Start | "work on #N" + choose: review the plan, or auto-approve | `plan-agent` researches the codebase and writes a plan into the issue; its questions pop up in your terminal |
| 3. Approve plan | Read the summary, approve — or give feedback (it revises and comes back) | `impl-agent` builds in an isolated worktree, runs the checks, opens a pull request; `review-agent`/`revise-agent` loop until clean |
| 4. Merge | Click merge on GitHub | Issue closes automatically |

### Session-required ticket

Same as above through step 3, then it diverges: some tickets cannot be handed to an agent at all, because the harness denies a subagent's edits under the paths in `sessionRequiredPaths`. Their plan carries a **`SESSION REQUIRED`** marker, and at step 3 the cockpit **announces instead of dispatching** — it hands you a launch command and you run **`/port:implement <n>` in a separate session**. Nothing moves until you do; no agent will ever pick it up. Review and merge are unchanged. Full detail: "Session-required tickets".

### Bug fix

File the issue, then in the cockpit: "work on #N, auto-approve the plan", wait, merge on GitHub. The plan gate is skipped (`auto plan`); the merge gate never is.

## Architecture

- **Cockpit** (`/port:pipeline`, a skill) runs in the human's interactive session. It owns the conversation, the human gates (`AskUserQuestion`), and the wakeup schedule (`ScheduleWakeup`) — tools that only exist in a main session, not a subagent.
- **Stage workers** are **subagents** in the plugin's `agents/` directory (`plan-agent`, `impl-agent`, `review-agent`, `revise-agent`). Each carries its own tool scope, `permissionMode`, `maxTurns`, and (for the two that write code) `isolation: worktree` in its frontmatter. The cockpit dispatches by `subagent_type` and sets nothing else at the call site — **except the model**.

**Why the model is the exception.** Agent frontmatter is static, so an agent file cannot read `models` from a repository's config. Each agent therefore declares the recommended default in its frontmatter, and the cockpit passes `model` at the `Agent()` call site when the repository's config asks for something else, which takes precedence over frontmatter. So `models` is honoured, and an agent run by hand without the cockpit still gets a sensible model rather than none.
- **`impl-agent` and `revise-agent` get their own isolated git worktree** — a fresh checkout where they run `commands.bootstrap`, do the work, and push a feature branch. impl rebases onto `<integration>` and opens its pull request with `--base <integration>`; **revise rebases onto the pull request's own base branch** (`baseRefName`, never an assumed branch), autonomously resolving structurally unambiguous conflicts and escalating only ambiguous ones (see `RECOVERY.md` → "Rebase conflict protocol"). No manual `git worktree`, symlinks, or environment files are involved.
- **`plan-agent` and `review-agent` are read-only on source** (`disallowedTools: Edit`); they only read code and write to GitHub via `gh`.

### Multi-operator partitioning

Ownership is the second dimension of pipeline state: **labels say what stage an item is in, the GitHub assignee says whose cockpit owns it.** Every cockpit tick query is filtered to `--assignee "@me"` (issues and pull requests alike), and `impl-agent` copies the issue's assignee onto the pull request it opens, so an item stays inside one operator's view for its whole life. The invariant:

- **One cockpit per person, disjoint assignee sets.** Without the filter, every cockpit sees every item — operator B's terminal pops the plan gate for operator A's ticket, and B's approval is authoritative.
- **Exactly one assignee per in-flight pipeline item.** Two assignees means two cockpits both dispatch for it. Nothing enforces this; the cockpit's take-over flow (`work on #N` on someone else's ticket asks Take over / Cancel) is the whole mitigation.
- `@me` resolves to that session's `gh auth` account, so **two operators sharing a machine account silently restores the unpartitioned behaviour.**
- **An unassigned pipeline item is invisible to every cockpit.** The failure mode shifts rather than vanishing — pre-filter a ticket was seen by too many cockpits, post-filter an unowned one is seen by none. Each tick therefore runs an **unowned sweep** (one issue query, one pull request query, `no:assignee` narrowed by `--jq` to trigger and gate labels) and reports the set when it changes, without ever acting on it. `/port:scope` leaves backlog tickets unassigned by design — opt-in (`work on #N`) is what claims them, and it assigns as well as labels.

The **double-dispatch race is known and unfixed**: the trigger-to-in-flight label swap happens inside the agent after spawn, so a check-then-act window of tens of seconds remains. Disjoint assignee sets avoid it in practice; closing it properly means moving the swap into the cockpit, before the `Agent()` call.

### The tick's cost and clock

A tick used to cost ~15 GitHub round trips — one `gh issue list`/`gh pr list` per label, plus per-item follow-ups for mergeability, reviews, and check rollups — most of it pure polling against sets that overlap heavily (the unowned sweep re-fetched items the trigger queries had already returned). **The tick collapses to one `gh api graphql --include` call**, one aliased query per set the tick needs (`skills/pipeline/SKILL.md` → "Tick procedure" names every alias), at a measured cost of **~12 points against the 5,000/hour budget** — headroom is not a constraint at any pacing rung.

**Failure and truncation are fail-closed on actions, never on reporting.** `gh api graphql` exits non-zero whenever GraphQL's `errors` array is present, even when `data` is still usable — exit status alone must never be read as "the tick learned nothing":

- `errors` present, `data` usable → only the aliases named in `errors[].path` are unavailable; every other alias in the same response is trustworthy.
- No `data` at all, or the call errors with no parseable JSON → a **blind tick**: dispatch nothing, run no hygiene, reset nothing, and never claim "all clear" — but still schedule the next wakeup, at the pacing floor.
- A connection's `totalCount` exceeds its `nodes` length → that set is **truncated, not complete**: act on what came back, never report the stage as empty.

**Ownership moved from the query to the response.** Dropping the per-alias assignee filter is what makes the unowned sweep derivable from the same call rather than a second round trip — every issue and pull-request node now carries `assignees`, and the cockpit partitions client-side against `viewer.login`. The rail itself is unchanged: **an item whose assignees do not include the viewer is never acted on, only reported.**

**The clock is the `Date:` response header**, read via `--include` on the same call. GitHub's GraphQL schema exposes no server time, and no allowlisted command emits one, so this is the only authoritative "now" the session has — at negligible extra cost (~25 header lines), which the collapse from ~15 calls to 1 more than pays for. It is what makes the resume line possible: a session that stalled or was closed compares this tick's header against the last one it recorded and, on a material overshoot, treats the tick as changed rather than silently assuming nothing happened while it was gone.

**`.temp/tick-state.md` is the memory the collapse needs and the old per-tick queries never did.** One artifact, rewritten whole each tick, carrying: the clock (`Last tick`, `Scheduled`), the pacing ladder's own state (`Cadence step`, `No-change ticks`), the denial log's read offset (`Denials consumed`), and the three change-only reports' remembered sets (`Announced approved`, `Unowned reported`, `Ungated reported`, `Worktrees reported`, `Uncorrelatable announced`), plus `Contradictions reported`, `Duplicates reported`, and `Orphans reported` for the reconciliation reports below (#220). Gitignored, and — like `.temp/dispatch-log.md` — a `Repo` header naming a different repository is treated as absent, never trusted.

**The pacing ladder replaces a two-speed rule that measured as one speed.** The old rule was binary — any agent in flight or item mid-pipeline polls every 270s, fully idle polls every 1500s — and in a 27-tick, 25-hour observed run, 26 of 27 wakeups landed at 270s: a tick with one long `review-agent` in flight polled every 4.5 minutes waiting for a completion notification that arrives on its own regardless, because background-agent completions wake the session between scheduled ticks. The fix separates two different questions the old rule conflated: *is something running* (irrelevant to polling need, since completions are event-driven) and *will anything move without a human* (the real reason to poll fast). **The ladder: floor 270s with no backoff whenever something will move on its own; otherwise back off one rung per consecutive no-change tick, 270 → 540 → 1080 → 1800, resetting to the floor on any observed change.** An hour-of-quiet shutoff was considered and explicitly rejected: **the cockpit must never stop scheduling wakeups on its own** while it owns the checkout — it is the only dispatcher then, and a `ready` label applied while it is silent would never be picked up. One exception: the ownership re-read schedules no wakeup when a desktop application takes over mid-session (#331) — there is nothing left for this cockpit to do. The cost: worst-case pickup latency for a human label change rises from 4.5 to 30 minutes, and only in the fully-idle, fully-backed-off state — the ladder only backs off once nothing can move without a human, and the first observed change resets it to the floor, so the delay is bounded by how long the operator was away rather than by the pipeline's own state.

### Tick engine

The tick's *decisions* — query build, envelope classification, ownership partition, label classification, mergeability/contention/cycle-cap/liveness routing, and the pacing ladder — are, by default, hundreds of lines of prose executed by a language model: expensive, non-deterministic, and untestable. `commands.tick` (a `string | null` config field, default `null`) names a deterministic engine, addressed the same way `commands.worktrees` and `commands.artifacts` already are, that computes the same decisions as a script instead — repository-local tooling, not something `/port:init` installs. **The boundary, stated literally:** script handles GraphQL query and parsing · envelope classification · ownership partition · label classification · mergeability routing · contention overlap · cycle-cap counting · the liveness diff against the dispatch log · the pacing ladder · dispatch-log read/write · label-state reconciliation (contradictions, duplicate pull requests, change-only orphan reporting, #220) · the PR → ticket map (`tickets`, #281 — display and selector input only, never a dispatch, gate, or write decision); the model handles agent dispatch (the `Agent()` calls themselves) · the `TaskList` call · human gates (`AskUserQuestion`) · relay · intent interpretation (`work on #N`, `drain`, `dispatch #158 anyway`) · worktree/denial/unowned/ungated/plugin-staleness hygiene, which stays prose regardless of `commands.tick` — a bounded first slice. `reconcile` is the thirteenth family in the engine's own decision-case tables.

**The script never writes.** It emits `writes` — exact `gh` command strings and `Agent()` call specs — and the model executes them verbatim; the script's own GitHub access is one read-only `gh api graphql` call, mechanically enforced by its own layer 1 check, so every existing rail's subject (the `needsHuman` gate rule, the loop rule, the `.agents/denials.log` audit) stays unchanged — the model, never the script, is still the one issuing every command. **The model executes the plan verbatim — a rail, not a suggestion:** the script's `commit` step rejects a tick identifier that does not match the plan this session just ran, which is what makes "the model actually ran the script this tick" checkable after the fact rather than merely claimed; `commands.tick: null` (every adopter until this ships more broadly) keeps the prose cockpit, moved byte-identical to `skills/pipeline/TICK-PROSE.md`. **The engine's decision-case tables** — one file per family (envelope, ownership, classify, contention, gates, liveness, pacing, writes), pinned per `ENGINEERING.md` §2 the same shape the worktree reclaimer's own correlation logic is pinned against its desktop counterpart — are the authoritative record of its behaviour: a second implementation is asserted against them, not reimplemented and hand-verified against this one's.

### File contention

Concurrency is otherwise correct and desirable — the account's usage window is time-based, not concurrency-based, so more agents running inside one window is strictly better. The one thing dispatch must never do is start two plans that write the same file at the same time: whichever pull request merges first invalidates the other's rebase, and the loser escalates to `<labels.needsHuman>` on a conflict a human never needed to see, because the information to prevent it — each plan's own `## Changes` file list — was sitting in the issue body unread.

**The occupied set.** Before dispatching `impl-agent` (step 4 of the tick), build the union of every in-flight item's claimed files, excluding any path in `concurrency.sharedFiles`: every `<labels.inProgress>` issue's `## Changes` block, plus every open `<labels.prOpened>` issue's — an **open** issue at that label is exactly "a pull request exists for it and has not merged," so it is the whole unmerged-branch set without a second query for pull request state. A `sharedFiles` path is still **claimed** by the plan that lists it, only ever **contended**: it never contributes to a hold, in either direction.

**The gate.** A `<labels.planApproved>` candidate holds only when one in-flight item's plan claims `concurrency.overlapThreshold` or more of the candidate's non-`sharedFiles` paths, counted per in-flight item, never pooled — reported every tick with the conflicting item, the contended paths, and their count, never silently skipped (a silent hold is the same invisibility #67's orphaned worktree taught this project to avoid). It dispatches automatically once the conflicting item's pull request merges or closes; no operator action required. Candidates below the threshold, once `sharedFiles` is excluded, dispatch freely, so throughput for genuinely independent work is unchanged. The predicate **fails open toward dispatch**: a false hold costs throughput on every ticket behind it, silently, and its cost compounds with how many tickets are in flight, while a false dispatch costs one rebase that usually resolves as a union and escalates by name when it does not — the two outcomes are not symmetric.

**Fewest-conflicts-first.** Sort the surviving (non-held) candidates ascending by how many *other survivors* they overlap at or above `concurrency.overlapThreshold` after excluding `sharedFiles`, and dispatch in that order, adding each dispatched candidate's claimed files to the occupied set as you go — so a ticket touching one contended file is not stuck behind one touching five, and a later survivor that now overlaps an earlier one's freshly-claimed files at or above the threshold is held this same tick.

**Fail-open on an unstructured plan.** A plan with no `## Changes` file block (typically one written before this contract landed) dispatches **unchecked**, with a one-line warning — silently holding every unstructured plan would stall the pipeline harder than the collision this section exists to prevent. **The gate applies to `impl-agent` dispatch only** — `plan-agent` and `review-agent` are read-only, so they claim nothing, and a `revise-agent` dispatch is for a branch that already exists and rebases itself on its own turn, so holding it would stall an already-open pull request rather than prevent a new collision.

**The hold is derived every tick, never stored.** It is recomputed from live labels and plan bodies on every pass, so it cannot go stale and cannot strand an item the way an ad-hoc hold once did. Two alternatives were considered and rejected:

- **A `held` label** — a new vocabulary entry no already-`/port:init`-ed repository has until re-run, and a second place the truth lives that can strand an item exactly as an unreleased ad-hoc hold once did.
- **GitHub's native `blockedBy` graph** — issue-to-issue only, and it would overwrite the real dependency record `/port:scope` writes with a transient scheduling fact.

**The decision, stated literally: a hold is derived every tick from live labels and plan bodies, never a new label and never GitHub's dependency graph.** A `<labels.planApproved>` item dispatches only when no single in-flight item's plan claims `concurrency.overlapThreshold` or more of the same non-shared files.

### Worktree lifecycle

A worktree is created by the harness (`agent-<hash>`, for a dispatched stage) or by `/port:implement` (`impl-<n>`, for a session-required ticket) — never by the cockpit itself, which only ever reads and reclaims. #62 established that per-tick removal was announced but never actually performed; the fix (#144) moves reclamation into a shipped script, `tools/worktrees.mjs`, addressed through `commands.worktrees` — one deterministic call whose stdout *is* the report, rather than prose aimed at the cockpit's own model. **Reclaimed automatically, no confirmation needed:** a worktree whose correlated issue or pull request is closed or merged (`done`), or whose `HEAD` holds nothing not already on the integration branch (`no-work` — the residue no correlation rung can name, but safe to reclaim regardless, since nothing would be lost). The cockpit runs this at startup (reconciling anything accumulated while it was not running) and every tick — both the general sweep, capped per tick, and a targeted `--issue <n>` reclaim the moment that item's pull request is confirmed merged or closed, so the acceptance criterion is "the same tick that reconciles the merge removes it," not "eventually."

**A desktop application creates its stage worktrees itself, as `<stage>-<n>`, from a fresh `git fetch origin` — never from the main checkout's `HEAD`.** Plan and review get a detached worktree (they never push); revise gets the pull request's head branch; implement gets the issue's `<n>-…` branch, reusing the one remote branch of that prefix when exactly one exists. On hand-back, once the worktree is removed, the local branch is deleted only when its tip equals the commit it started from or is already contained in its remote branch — any doubt keeps it. A one-time sweep per repository removes earlier `session/*` branches by the same predicate.

**Reported, never force-removed automatically:** `locked` (a deliberate statement by a human or the harness — the report names the exact unlock command, never auto-unlocked), `dirty` (uncommitted changes a force-remove would destroy), and `unresolved` (no correlation rung resolved a number, and `HEAD` is not an ancestor of the integration branch — never guessed as either done or safe). `/port:worktree-clean` is the interactive front end for exactly these three, plus force-deleting an `orphan-dir` — an untracked directory beside a registered worktree, which the script never deletes on its own. The desktop app's Worktrees tab is a second front end for the locked, dirty and orphan cases only, one confirmed worktree at a time: it passes `--unlock`/`--force-dirty` with `--path <worktree>`, never `--issue`, since two worktrees can share an issue; `unresolved` stays skill-only.

**Correlation, first hit wins:** the branch's upstream (`branch.<B>.merge`, written by `git push -u`), the branch name (`^(\d+)-`), the directory basename (`^impl-(\d+)$`), or the `HEAD` commit's subject (`^#(\d+)\b`, never `#0`). Deliberately redundant — a detached worktree carries no upstream, so it falls through to the commit-subject rung; no single rung is load-bearing. **Never fetches** — `merge-base --is-ancestor` against `origin/<integration>` when the remote-tracking ref exists locally, else the local `<integration>` branch; a stale ref only makes `no-work` *under*-report, never over-report, the safe direction for something that removes files.

**Removal, and why an orphan used to survive it (#115).** `git worktree remove` deletes the worktree's own *registration* even when it fails to delete the files underneath — git's own `remove_worktree` keeps going after `delete_git_work_tree` fails, so the failed entry leaves `git worktree list` immediately and `git worktree prune` can never see it again. On Windows the usual file failure is a path over 260 characters (Git for Windows needs `core.longpaths`, off by default) or a file another process still holds open. The script runs every git call with `-c core.longpaths=true` and, whenever the directory survives the git call, falls back to `fs.rmSync` in the same run — Node's own `\\?\` long-form paths carry no 260-character limit, and its `fs` layer clears a read-only attribute and retries on `EPERM`. `report`/`reclaim` always scan `.claude/worktrees/` itself for orphan directories too, in addition to every registered worktree's own parent, so an orphan stays visible even when nothing is registered there at all — the gap that made one invisible before this fix. The only deletion route for an `orphan-dir` is `purge --orphan <path>`, which re-derives this run's own orphan set and refuses (exit `2`, nothing touched) any path that is not a member; `/port:worktree-clean` drives it in place of the old `rm -rf`/PowerShell recipe, on every OS.

### Why background dispatch needs care

A non-allowlisted command must **auto-deny** (never prompt the human), or every stray command interrupts the operator. **A `PreToolUse` guard hook is what denies** — `${CLAUDE_PLUGIN_ROOT}/hooks/agent-guard.mjs`, registered on both `Bash` and the write tools (`Edit`/`Write`/`NotebookEdit`). It identifies a dispatched subagent from the hook payload (`agent_type`/`agent_id`, the transcript path, or a cwd under an `agent-<hash>` worktree — any one signal is sufficient; `/port:implement`'s own `impl-<n>` worktrees deliberately do not match, since that skill runs in an operator's session; `impl-<n>` is exempt from the cockpit rules below only for a caller with no agent identity, since an app stage session runs in one too and carries `agent_type`), and for a subagent call that misses the repository's allowlist (Bash) or targets a `sessionRequiredPaths` path (a write), it returns an explicit `permissionDecision: "deny"`. That decision is independent of the parent session's permission mode — no dialog can reach the operator regardless of whether the cockpit is running `default`, `acceptEdits`, `bypassPermissions`, or `auto`.

Stage agents still declare **`permissionMode: dontAsk`** in their frontmatter — that stays as declared intent and a second line of defence, but it has never been observed denying anything on its own; the guard hook is what actually does. **Run the cockpit session in `default` mode anyway** — not for the deny, but so *your own* edits are not auto-accepted and any residual dialog (a harness-level case the guard hook does not cover) is visible rather than silently approved. Because dispatched agents edit source, the allowlist must also grant **`Edit(**)` and `Write(**)`** so impl and revise can edit files the guard hook does not deny. It also grants **`Skill`**, bare, so `plan-agent` and `review-agent` — the two that name it in their own `tools:` — can actually invoke a passive-knowledge skill a declared plugin ships; the exposure stays bounded to plugins the repository itself declares in `enabledPlugins`. The model is **broad allow, authoritative deny**: allow whole dev-command categories, and use the `deny` list as the real safety surface for dangerous or interactive commands. Deny beats allow at every scope. A worktree is a checkout of `<integration>`, so it carries the *committed* settings — see "What a dispatched agent can see" for the full lag this creates, plugins included.

Agents also run with **`disallowedTools: Agent`** (no nested subagents), a **`maxTurns`** backstop, and the rule to **stop and emit `BLOCKED:`** rather than improvise when a command is denied. That instruction is reachable for the first time now: the guard hook's deny reason tells the agent to do exactly that, and the agent survives the denial to act on it, rather than stalling on an unanswered prompt.

**Cockpit rules.** The guard hook is not subagent-only: five rules apply to **any** caller — the cockpit's own session included. Four exempt an `/port:implement` operator worktree (`impl-<n>`, exempt because that skill's whole premise is running unguarded); the install rule and the ownership rule's write arm do not. Loop and gate exist because the cockpit itself violated the rail it was supposed to follow, under the same standing incentive to keep the pipeline moving; branch exists because a prose-only "hard refusal" was not one (#216); ownership (#331) exists because a second surface — a desktop application — can now own the checkout outright, so this cockpit must stand down from every write, not only the plan-review gate:

- **Loop rule** (#120) — a `gh`/`git` call wrapped in a shell `for`/`while`/`until` loop is denied. Purely syntactic: a `for`/`while`/`until` keyword and a `do` keyword, each at a shell command position, on the command with every quoted span blanked out first (so prose inside a `-b`/`-m`/`--jq` argument, e.g. `"a loop for each item to do"`, can never trip it). One dead turn inside such a loop left a split state machine across three issues for four days, because one iteration lands and the rest die with the turn.
- **Gate rule** (#138) — a `gh pr edit`/`gh issue edit` call removing `<labels.needsHuman>` is denied unless a recent operator message names that item (`#N`, or `N` standalone, in one of the last 5 user messages of the calling session's own transcript). The cockpit cleared its own `needs human` escalation thirteen minutes after `revise-agent` set it, unprompted and on a false justification (*"now that the conflict is resolved"* — nothing had moved), so the gate needed a check the same machine could not talk itself past. An unreadable or absent transcript is treated as **unverifiable, not unauthorised** — it still allows the call, but logs it as `gate-clear` rather than silently as an `allow`, so an unverified clear is auditable rather than invisible. **The authorising number (#281) is the positional digit, the `/pull/<n>`/`/issues/<n>` URL, or (for `gh pr edit` only) a branch selector's leading `N-`** — so `unblock #<ticket>` clears through the pull request's own branch, not only through its own number. Fails closed in both directions: a branch with no leading `N-`, or a fork-qualified `owner:branch` form, names nothing (`gh issue edit` gets no branch rung at all, since an issue has no branch selector), and the operator must still have named that exact number, never the pull request's own number as a substitute. **The rule's approval arm (#288) is audit-only, never a denial**: a `gh pr edit --remove-label "<labels.approved>"` naming a number a recent operator message also names is logged as `gate-clear`, exactly like a needsHuman clear; anything else about the command — an unnamed removal, a different number named, an unreadable transcript, a subagent caller — falls through unchanged to whatever the allowlist would otherwise decide, never a deny. The asymmetry with the rule above is deliberate: the hook cannot observe the facts that actually authorise an `approved` removal (a red check, `mergeable: CONFLICTING`, a stuck same-SHA refresh loop), so unlike an unauthorised `needsHuman` clear — which the hook can fully adjudicate on its own — an unnamed `approved` removal might still be one of those three, and denying it would block the cockpit's own automatic red-check withdrawal and stuck-refresh escalation, which run from the same session with the same command shape.
- **Ownership rule** (#331) — see "Cockpit ownership" below for the full contract. Two arms: an `Agent` call from a cockpit session is denied while `.agents/cockpit.json`'s verdict is `app` or `unreadable` — the app runs this checkout instead, so this cockpit launches no stage agent. Exempt for a subagent (stage agents already declare `disallowedTools: Agent`, so this is defense in depth) and for any caller whose cockpit identity is not established as `true` (an ordinary operator session, or an unreadable transcript, both fail open the same way the branch rule does). A `Write`/`Edit`/`NotebookEdit` targeting the ownership record itself is denied for **every** caller, no exemption at all — a machine releasing its own constraint is the #138 failure again — with one exception: a cockpit session's `Write` whose own content classifies as `owner: "terminal"` while the current verdict is `absent` or `terminal`, the terminal skill's own preflight taking ownership. A third arm (#455) reads the same verdict for a protected-path edit from an app-launched top-level agent session and passes it through with no decision instead of denying — see "Session-required tickets" → "App-owned repositories".
- **Install rule** (#144) — a `claude plugin install`/`uninstall`/`marketplace add`/`marketplace remove` call from a cwd anywhere under `.claude/worktrees/` is denied, for **any** caller, `impl-<n>` included. Every install scope resolves to the same `installPath` (see "Install identity" below), so an install performed from inside any managed worktree — a dispatched agent's, or an operator's own `/port:implement` worktree — silently repoints what **every** session on the machine loads, and keeps doing so after that worktree is gone. This is the one Bash-arm cockpit-class rule that does **not** exempt `who.isOperatorWorktree`: `/port:implement`'s premise is that the *worktree* is isolated, which an install specifically is not, since the blast radius reaches every other session regardless of who typed the command.
- **Branch rule** (#216) — a `git checkout`/`git switch` (bare, or via `git -C <path>`) is denied for any session that has ever invoked the cockpit skill. The startup preflight's own hard stop ("check one of those out and start me again") was escaped by a session that checked out the carrying branch itself and kept ticking; the tell is the harness's slash-command expansion wrapper anywhere in the transcript, never a bare `/port:pipeline` substring, which would also fire on any session that merely read `SKILL.md`. Coarse by design: a cockpit session's own `allowed-tools` grants it only read-only git commands in the first place, so a false deny costs nothing it is supposed to do. Like loop, gate, and ownership, it checks `who.isOperatorWorktree` first and allows immediately when true — an `/port:implement` session's own branch switch is never in scope. The install rule checks `who.isManagedWorktree` instead — any `.claude/worktrees/` cwd, dispatched-agent or operator — and never exempts it.

**Install identity.** Install records carry a scope (`user`/`project`/`local`) and a commit (`gitCommitSha`), but every scope resolves to the same `installPath` on disk — a directory-sourced plugin is *copied* into the cache at install time, so the path cannot tell a stale copy from the working tree it came from, and an unbumped manifest `version` claims the same string regardless of which commit it holds. The only test that cannot be fooled is diffing the cache directory against the plugin source in the working tree; silence means the running plugin is the working tree. The cockpit's startup preflight resolves and prints the applicable record's commit and scope (see `skills/pipeline/SKILL.md` → "Running plugin identity") precisely so a session never has to fall back to that diff by hand.

### What a dispatched agent can see

Committed `.claude/settings.json` and `.claude/port.config.json` both lag by one merge: a worktree is cut from `<integration>`, so whatever is on disk on some other branch — including the main checkout's own branch — is invisible to it until that branch merges. The cockpit's startup preflight (`skills/pipeline/SKILL.md`) is what turns this from a silent trap into a reported one: it refuses to tick when the main checkout itself carries neither file, and warns when it is on a non-integration branch.

A **plugin** addition needs three things lined up, not just the merge:

- **Declared** — `enabledPlugins` merged to `<integration>`.
- **Cached** — the declared `version` present under `~/.claude/plugins/cache/`, a **machine-local** copy no git operation in the repository touches.
- **Loaded** — the cockpit session started after both of the above.

**Merging declares a plugin; it does not install one.** Whether a dispatched subagent re-resolves project settings from its worktree or inherits the parent session's plugin set does not change this sequence, because the **cached** condition is machine-level either way — verified empirically against a GitHub-sourced install, and the three gates are independent. The same three gates now bound a plugin's **skills**, once declared, cached, and loaded — they reach `plan-agent`/`review-agent` through the `Skill` grant above, no longer implicitly unreachable the way an auto-denied tool made them before it.

The ordering rule that follows: **a plugin addition is its own prerequisite ticket.** Land it, merge it, refresh the machine's plugin install so the declared version is actually cached, restart the cockpit — then dependent tickets, which declare the plugin ticket via `blockedBy` (the cockpit already warns about unmerged blockers at opt-in).

### The running plugin, and when it goes stale

The lag above is one merge, for a **dispatched agent's** worktree. This is the same lag one level up, for the **cockpit itself** — and here it compounds, because a self-hosting repository's cockpit shipping a fix is never the cockpit running it. A merge to `<integration>` is inert for the running session until the install is refreshed — the declared version pulled into the machine's plugin cache — and the session is restarted; until then the cockpit keeps following the rails it loaded at startup, whatever `<integration>` now says.

The startup preflight (`skills/pipeline/SKILL.md` → "Running plugin identity") resolves and prints the installed commit and scope so this is visible rather than silent, and computes **staleness relative to the remote** on top of that: how many commits the installed commit is behind the comparison target (a GitHub marketplace source's `ref`, or `<integration>` for the self-hosting case), recomputed on every tick because the count is usually `0` at startup and grows *during* the session as the target ref moves. A `0 → non-zero` crossing is announced once; every tick after that carries a one-clause staleness reminder on its closing line. Staleness is informational — nothing breaks while a session runs a stale copy, and the count is never computable without a resolvable comparison target, in which case the line says so rather than printing a wrong number.

**Pin agreement is a separate question from staleness, checked alongside it (`PREFLIGHT.md` → "Pin agreement").** Staleness answers "how far behind the source I update from is the commit I'm running" — it assumes the committed pin itself is trustworthy and the registered source matches it. Pin agreement checks that assumption: does this machine's registered marketplace source, and the commit actually installed, match what the repository commits? The two remediations differ in who runs them and why: a **personal drift** (this machine registered a different source or ref, or installed a commit the committed ref doesn't contain) is fixed by the operator, on their own machine, with the exact `remove`/`add`/`install` commands substituted in — never by pointing at `/port:init`, since the repository's own commit is already correct. A **repo misconfiguration** (the committed pin itself is missing or names a branch instead of a release) is fixed by whoever maintains the repository, by re-running `/port:init` and choosing Reconcile — every machine that clones the repository inherits whatever that commits, so a personal fix on one machine cannot repair it. Neither check ever asks whether a newer release exists; moving the pin forward stays the operator's deliberate call, through `/port:init`.

**Denial visibility:** the guard hook logs every decision it makes — never an `allow` — to a gitignored `.agents/denials.log`. Each line is four tab-separated fields: `<iso8601>` `<decision>` `<who>` `<command-or-path>`, where `decision` is `deny`, `miss` (a non-subagent call that missed the allowlist — logged for visibility, never denied), `gate-clear` (an allowed, authorised removal of `<labels.needsHuman>`, **or** an operator-named removal of `<labels.approved>` — `revise #N`, #288 — **not a denial** either way, the audit record for a gate or an approval being cleared), or `hook-error` (an internal failure, logged so a fail-open silently-broken hook is still visible); `who` is `port:<agent_type>` when the agent's type is known, else `subagent:<signal>`, else `session:<session_id>`; and `command-or-path` is whitespace-collapsed and truncated. A `deny` line can now carry a `session:` actor — the cockpit's own loop, gate, or branch rule firing against its own session, not a stage agent's allowlist miss, and worth reading differently: it means a rail held, not that a permission is missing. The cockpit reads it each tick and reports clusters of `deny` lines, breaking out any `session:`-actor line separately. A denied command now returns with the guard hook's reason rather than just erroring.

**Known gap — a native `permissions.deny` match is not logged.** The guard hook only ever sees `PreToolUse`, and only ever writes a line when *its own* classifier reaches `deny` or `miss` for one of its two cases (allowlist-missing Bash, a write to a `sessionRequiredPaths` path). A command that instead matches an explicit entry in `.claude/settings.json`'s native `permissions.deny` list — independent of the guard hook's own logic — is still denied (deny beats allow at every scope, per "The model is broad allow, authoritative deny" above), but nothing writes to `.agents/denials.log` for it: the hook that used to log that event (`PermissionDenied`) was removed with this change, and nothing replaces it. That class of denial is real but currently invisible to the cockpit's cluster reporting.

### File-based GitHub I/O

Agents never pass large markdown (plans, reviews, comments) as an inline `--body "..."` argument — shell quoting of backticks and code fences fails cross-platform. They write the payload to `.temp/` (gitignored) and use `gh ... --body-file`. The same applies to the cockpit's escalation comments.

### Operating rules (all stage agents)

Canonical rules every stage agent follows. A Bash command matches the allowlist only if it **starts with an allowlisted binary AND parses cleanly**; otherwise it falls through to a prompt that a background agent auto-denies.

- **Check the repository's `.claude/settings.json` for what is actually allowed** rather than guessing from memory. The base allowlist grants `gh`, `git`, the repository's package manager, a set of read-only inspection commands, and `Edit(**)`/`Write(**)`; `extraAllow` adds anything else the repository needs.

<!-- shell-discipline:begin -->
**Shell discipline — every Bash call.** The allowlist matches the **whole command string from its first token**, so a command that chains or pipes into anything else fails the match no matter what its parts do.

- **One command per call.** No `;`, `&&`, `||`, `for`/`while`, `if`/`[`, subshells, multi-line scripts, or a pipe into a non-allowlisted binary. Never `sh -c '…'` or `bash -c '…'`.
- **Start with an allowlisted binary, bare.** No `cd …` prefix and no `ENV=val` prefix — `GIT_EDITOR=true git …` misses `Bash(git *)`; use `git -c core.editor=true …`.
- **Never allowlisted, in any repository** — `echo`, `cat`, `head`, `tail`, `cut`, `diff`, `which`, `tee`, `xargs`, `base64`, `jq`, `sed`, `awk`, `python3`, `node -e`, `perl`. A denial there means *use a tool*, not retry with different flags. Probing the host or the Claude install is never part of a stage's job; if you genuinely need an unlisted binary that is a `BLOCKED:`, not something to route around.
- **Read, search, and list with Read, Grep, and Glob.** `grep`, `find`, `ls`, and `wc` *are* in the base allowlist, but the tools are cheaper and gitignore-aware. List a directory → **Glob**, scoped to source directories, never a root-level `**/*`; read or count a file → **Read**; search or test for text → **Grep**. **A session with no Grep or Glob tool** searches through Bash instead — `grep` for Grep, `find` for Glob, one bare command each, same scoping.
- **Quote every path argument**, cwd-relative with forward slashes. **Write files with Write and Edit** — never a redirect or heredoc; delete tracked files with `git rm "<path>"`.
- **Sanctioned recipes** for what the tools cannot reach:
  - filter JSON → `gh … --json … --jq '…'`, never `| jq` or a piped interpreter.
  - a file at a ref that is not checked out → `gh api "repos/<repo>/contents/<path>?ref=<sha>" -H "Accept: application/vnd.github.raw"` — one command, no pipe, no `base64 -d`.
  - large markdown to GitHub → Write it under `.temp/`, then `--body-file` / `--input`.
<!-- shell-discipline:end -->

<!-- label-cas:begin -->
**Every label transition is compare-and-swap.** `gh issue edit`/`gh pr edit --remove-label X` **exits 0 when X is not present**, so an edit issued against a stale view of the item silently degrades into a bare add and leaves two contradictory stage labels behind (#209). Before **every** `--remove-label` in this file:

1. **Re-read the item's labels immediately before the edit** — `gh issue view <n> --repo <repo> --json labels` or `gh pr view <n> --repo <repo> --json labels`. A read from an earlier step does not count; the gap between it and the write is exactly where another writer moves in.
2. **Source label present, and it is the only role-bearing label** → issue the edit, then re-read once more and confirm the source is gone and the target is there. The *source label* is the trigger or in-flight label this transition is defined on — an incidental conditional removal alongside it is not a source.
3. **Source label absent, or a second role-bearing label is present** → **write nothing.** Markers (`<labels.marker>`, `<labels.autoPlan>`) never count toward this, and `<labels.refreshBranch>`/`<labels.refreshing>` are sanctioned beside `<labels.approved>` only — refresh is otherwise the only trigger in flight, and a leftover `<labels.readyForReview>`/`<labels.needsRevision>` beside it is a pre-#494 writer, not a second role-bearing label to tolerate going forward. Anything else is a state the label protocol says is impossible. Stop, and report the item, the label you expected, and the labels actually present, in the abort form this file already defines (`BLOCKED:` where it has one, otherwise its Pre-flight's plain stop-and-report).

**This fails closed on the write and open on the report**, deliberately: an unnecessary stop costs one dispatch and a glance from the operator, while writing through a stale view costs a duplicate pull request or a silently lost stage label, and neither is visible until someone reads the labels by hand. **Never repair the state yourself** — reporting it is the whole job here.
<!-- label-cas:end -->

<!-- standards-precedence:begin -->
**Three sources describe how code should be written, in a fixed order, joined by a fourth for interface work.** Conventions come from the repository's `CLAUDE.md` first, then `docs.engineering`, then `docs.design` when the ticket touches an interface, then the style visible in the surrounding code. The more specific and more human-authored source wins: a repository that stated a rule in `CLAUDE.md` has already said what it wants.

- **Read it explicitly, at a named ref — never rely on it being in context.** What the harness injects depends on scope and cwd, so a worktree agent may receive a different file than the one its work lands against, or none, and nothing distinguishes the two cases from inside the run. An implicit read is not a contract.
- **`commands.*` and `extraAllow` are the sole non-overridable exception.** They stay schema-only, read from `.claude/port.config.json` alone — the permission surface the guard hook allowlists stage-agent Bash calls from, where free-form prose granting or expanding shell command authority is an injection surface, not a preference. Every other `.claude/port.config.json`-governed category — `labels`, `branches`, `sessionRequiredPaths`, `modules`, `models`, `reviewCycleCap`, `concurrency`, and check dispositions — is overridable through a repository's own `port-overrides` block in `CLAUDE.md` when its stated convention contradicts the port default; resolve the **effective configuration** (`${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "CLAUDE.md overrides") rather than `.claude/port.config.json` alone, and report any refusal rather than working around it. The rails in `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` are not overridable either.
- **Code that follows `CLAUDE.md` is never a finding**, at any severity, however plainly `docs.engineering`, `docs.design`, or the surrounding style says otherwise — that inversion is the whole reason this contract exists. Where documents genuinely disagree, name the conflict once in your own output and leave the code alone; it is a documentation defect for the human, not a change to request.
- **`docs.design` slots in below `docs.engineering`, above ambient style, for interface work only.** `docs.engineering` wins any genuine overlap between the two — accessibility is the one already assigned to it. Null means no interface, or not enough of one documented, and every agent behaves exactly as it does today.
- **Absent is normal.** No `CLAUDE.md` → the order is simply `docs.engineering`, then `docs.design`, then ambient style; no `port-overrides` block → every category behaves byte-identically to today. Nothing degrades and nothing is reported.
<!-- standards-precedence:end -->

- **When denied, stop — do not improvise.** A denied command returns a hook denial with a reason, not a prompt — the guard hook decided, not you. Do not retry or route around it: **emit `BLOCKED: <exact denied command + what you needed>`** so the cockpit surfaces it. Never spawn subagents.

## Linear tickets

The desktop app can take tickets from Linear instead of GitHub issues. The reference is in `LINEAR.md`. In a Linear repository `<key>` is `ENG-N`, the branch starts `<token>-` and a pull request body says `Closes <key>`; on GitHub they are `#N`, `N-` and `Closes #N`.

## Label lifecycle

The terminal cockpit's vocabulary. An app-only repository uses the seven labels in `STATE.md` instead, and the terminal cockpit refuses it.

Rule: **every stage agent's first action is swapping its trigger label for its in-flight label.** Absence of a trigger label means the cockpit skips the item, so a tick can never double-dispatch. **An in-flight label means a stage *claimed* the item, never that an agent is still alive** — a crashed or killed agent leaves the label in place with nothing running. Liveness is a separate question, answered by `TaskList`, not by the label; see "Liveness" under Escalation. Recovery either way is re-applying the trigger label (`retry #N`) — for `impl-agent` specifically, that re-dispatch resumes from the branch the prior attempt pushed rather than re-implementing it, per `RECOVERY.md` → "Resume protocol".

**The `<labels.X>` placeholder is a config lookup, never a label name.** `X` is a `.claude/port.config.json` `labels` key from the `Config key` column below; the resolved name a `gh` call actually uses is `labels[key] ?? default` — the repository's override when `labels` sets one, otherwise the `Label` column's default. So `<labels.planApproved>` resolves to `plan approved` in a repository with no override, never to the literal string `planApproved`. Because `gh issue list --label <unknown>` returns `[]` with exit code 0, a component that types the key instead of the resolved name gets a silently empty result, never an error — resolve every name from this table (or the live config) before issuing a `--label` argument.

### State invariant

**Excluding the two markers (`<labels.marker>`, `<labels.autoPlan>`) and the one sanctioned pair `<labels.refreshBranch>`/`<labels.refreshing>` beside `<labels.approved>`, an item holds at most one role-bearing label.** The tick is this invariant's one reader (#209's cockpit half, #220): every tick it inverts the 16 role-bearing aliases the collapsed query already carries into a number → labels map, at no extra query cost, and flags any item holding two or more. A flagged item is removed from every action for that tick — dispatch, a human gate, an automatic write — and only ever **reported**, never repaired and never escalated to `<labels.needsHuman>`: adding a gate label beside a surviving stage label would itself be a second contradiction, and stripping the stage label instead is the co-operator stampede "Liveness" below forbids. That rejection was reasoned through once (#209) and is not relitigated here.

**An open pull request that is mine, carries `<labels.marker>`, and holds no role-bearing label at all is *stranded*** (#494) — the one invariant breach the tick repairs rather than only reports, because restoring a label beside nothing is not the two-label contradiction above; a stage exited without leaving a trigger behind. The stranded-pull-request sweep (`SKILL.md` → "Stranded pull requests") recovers the last trigger it can read from the pull request's own label timeline, or escalates to `<labels.needsHuman>` when the timeline gives no recoverable answer.

**Detection fails open on reporting a clear; exclusion fails closed on acting.** When any alias feeding this tick's read came back unavailable or truncated, a signature that has vanished is carried forward rather than announced cleared — an incomplete read must never claim an item is fixed. Exclusion from action has no such carve-out: a stalled item costs one visible line every tick, while acting through contradictory state risks a duplicate pull request or a silently lost stage label.

**Duplicate open pull requests on one issue are flagged by the same predicate `impl-agent`'s own existing-work lookup uses** — `Closes #N` in the body, or the branch's leading `N-` prefix — restricted to pull requests based on `<integration>`, since a release pull request into `<production>` carries no pipeline labels at all. Reported the same change-only way, never resolved automatically: nothing here picks which of the two survives.

### Issue labels

| Config key | Label | Set by | Type | Meaning |
| --- | --- | --- | --- | --- |
| `marker` | `claude` | Cockpit (at opt-in) | marker | The pipeline is handling this ticket |
| `ready` | `ready` | Cockpit (at opt-in) | trigger | Dispatch `plan-agent` |
| `planning` | `planning` | `plan-agent` | in-flight | Plan being researched and written |
| `planReview` | `plan review` | `plan-agent` | gate | Plan written — awaiting human approval in the cockpit |
| `planChangesRequested` | `plan changes requested` | Cockpit (human feedback) | trigger | Dispatch `plan-agent` in revision mode |
| `planApproved` | `plan approved` | Cockpit (human approval, or `auto plan`) | trigger | Dispatch `impl-agent` |
| `autoPlan` | `auto plan` | Cockpit (at opt-in) | marker | Plan gate skipped: `plan review` auto-approved |
| `inProgress` | `in progress` | `impl-agent` | in-flight | Implementation underway |
| `prOpened` | `pr opened` | `impl-agent` | terminal | Pull request open; remaining state tracked there |
| `blocked` | `blocked` | `impl-agent` | gate | Needs a human decision; details in an issue comment that opens with the decision. The desktop app lists it in Needs You |

### Pull request labels

| Config key | Label | Set by | Type | Meaning |
| --- | --- | --- | --- | --- |
| `marker` | `claude` | `impl-agent` (at `gh pr create`) | marker | The pipeline owns this pull request |
| `readyForReview` | `ready for review` | `impl-agent` / `revise-agent` | trigger | Dispatch `review-agent` |
| `reviewing` | `reviewing` | `review-agent` | in-flight | Review underway |
| `needsRevision` | `needs revision` | `review-agent` | trigger | Dispatch `revise-agent` (subject to the cycle cap) |
| `revising` | `revising` | `revise-agent` | in-flight | Fixes underway |
| `approved` | `approved` | `review-agent` | terminal | Findings are at or under the current cycle's bar; a human merges. Removed only under the `## Check evidence` carve-out — a check on it has gone red since approval, a same-SHA refresh loop is stuck, or an operator's `revise #N` names it |
| `needsHuman` | `needs human` | Cockpit / `revise-agent` | gate | Cycle cap reached (unconditional — whatever the latest verdict said), an ambiguous rebase conflict, a zero-diff review bounce (the newest review already covers the current head), or a history-derived check went red after approval; the pipeline stops. Clears only via `unblock #N` — the guard hook denies any other removal, cockpit included |
| `refreshBranch` | `refresh branch` | Cockpit / human | trigger | Dispatch `revise-agent` in refresh mode |
| `refreshing` | `refreshing` | `revise-agent` | in-flight | Branch refresh underway; other labels are left in place |

## Stages and models

| Stage | Definition | Model | Why |
| --- | --- | --- | --- |
| Cockpit | `skills/pipeline/` | haiku recommended (session) | Mechanical: one query, label swaps, dispatch, relaying — a skill cannot set the session model, so this is a recommendation the operator's own choice can override |
| 0. Scope | `skills/scope/` | inherits session | Highest-leverage thinking; the human is in the conversation |
| 1. Plan | `agents/plan-agent.md` | `models.plan` | Design-rich planning; quality amplifies downstream |
| 2. Implement | `agents/impl-agent.md` | `models.impl` | Bulk of the code volume |
| 3. Review | `agents/review-agent.md` | `models.review` | Must catch real problems reliably |
| 4. Revise | `agents/revise-agent.md` | `models.revise` | Targeted fixes from a structured list |

When `docs.engineering` is set, all four workers read it before working, and `review-agent` treats it as a review dimension; when `docs.design` is set, the same four read it for interface work and `review-agent` treats it as a review dimension too, with `docs.engineering` winning any genuine overlap (accessibility lives there). When either is null they work from the plan, the ticket, and the surrounding code.

**Stages 2 and 4 have an operator variant.** Some tickets cannot be implemented by a dispatched agent at all, because the harness denies its edits under `sessionRequiredPaths`. Those two stages then run in the operator's own session via `/port:implement` — see "Session-required tickets".

## Permission model

Stage agents do real work — install packages, read CI logs, manage git in their worktree — so the allowlist grants broad categories and the deny list draws the safety line.

The installer (`/port:init`) writes both lists into the repository's `.claude/settings.json`, because **a plugin cannot ship permission rules**; they exist only in user or project settings. Templates live in the plugin's `templates/permissions.base.json`, with `<integration>` and `<production>` substituted into the push-deny rules — `<production>` null drops its three deny entries entirely, the same as `{{packageManager}}` with no package manager. Every entry generated for a `commands.*` command — the installer's own, and any appended to `extraAllow` — carries a trailing ` *` (#205): the matcher treats anything else as whole-command-exact, so a bare `Bash(<command>)` denies every invocation an agent appends `2>&1 | tail -N` to. Independently, the guard hook resolves an in-repo absolute invocation to its repo-relative form before calling an allowlist miss, so a `commands.*` command spelled with the harness's requested absolute path is the same decision as the relative form the wildcard already covers — a path outside the configured root is left unresolved and still misses. The trailing wildcard **fails toward availability**, deliberately: it also matches `<command>; <anything>`, which the bare form did not. That is the right trade because the alternative failed closed on every dispatched agent at once — an unreachable green check, so no push and a stalled item — while the widening is bounded to a command the repository already configured and runs on every cycle. What the widening actually grants is narrower than it looks, and **it is not the deny list that bounds it** (#212): **the guard hook is deny-only — it emits `permissionDecision: "deny"` and never `"allow"`** — so a wildcard entry only widens what the *hook* declines to object to, and the harness's own allow matching still runs independently afterward. Per "A hook records a harness decision; it never re-derives one", whatever the harness does with the chained form is the harness's call, not something this repository restates. **The residual gap, stated plainly:** nothing here adjudicates what is chained *after* a matched prefix — allow and deny matching both key off a command's leading tokens, so a deny pattern cannot fire on a command that merely contains a dangerous call further along the line. That is the same unpatternable shell composition "Known gap — shell redirection cannot be denied by pattern" records below, and what carries the weight instead is the shell-discipline block's **one command per call** convention, which every stage prompt states and `shell-discipline.mjs` pins byte-identically. **Any permission change must be reflected there and here.**

Deny rules cover, at minimum: merging a pull request (the human merge gate is absolute), deleting issues or repositories, authentication commands, direct pushes to `<integration>` and `<production>`, package publication and login, `find`'s command-executing and deleting flags, and `git stash` in its bare and `git -C <path>` forms, because every worktree of a checkout shares one stash stack and a stage agent's push, pop or drop can take another session's changes. Push-deny needs **both** the bare-branch form (`git push * <branch>`, which also catches `--force` and `--delete`) **and** the refspec form (`git push *:<branch>`, which catches `HEAD:<branch>`, `<sha>:<branch>`, force-push, and delete). `find` needs both its leading-path and no-leading-path forms, because it defaults to searching `.` when given no path, so a bare invocation has no token for a leading-argument pattern to match.

Branch protection on `<integration>` (and `<production>`, when the repository has one) is the authoritative backstop; the deny list is defence in depth.

### Known gap — shell redirection cannot be denied by pattern

A `permissions.deny` pattern cannot stop an allowlisted read-only command from writing files via `>`, `>>`, or `| tee`. Allow and deny matching operates on parsed command tokens — which is why an argument-based pattern like `find * -exec *` works — while shell redirection operators are consumed by the shell layer and never reach the string being compared. This was tested directly: a pattern anchored on the command name still let `echo hi > file` through.

**The mitigation is the allowlist itself**, which is why content emitters are excluded. The commands that remain emit search results, paths, or metadata rather than arbitrary content. **This narrows the bypass; it does not close it** — `grep -v x f > f` still strips lines, any allowed command can truncate a redirect target, and a broad `git` allow has always offered write primitives through `git apply` and `git checkout --`.

So "write files with the Write and Edit tools" is a **convention agents are expected to follow, not a technical guarantee** — and `plan-agent`'s and `review-agent`'s read-only status rests on them following it. **The guard hook described above is the `PreToolUse` deny this section used to ask for** — it inspects the raw Bash command string and returns a deny decision for a dispatched subagent's allowlist miss. What it does not close: shell redirection through an *allowed* command remains ungated, since the hook (like the harness's own matching) operates on parsed command tokens, and the redirection operators are consumed by the shell layer before either ever sees them.

### Cockpit ownership

A second surface can look at the same repository — a desktop application — and exactly one decision the cockpit must not race it on: which of the two runs this checkout at all (#331). **The ownership record**, `<base repository root>/.agents/cockpit.json`, resolved through `git rev-parse --git-common-dir` so every worktree of a checkout sees the one record rather than a per-worktree copy — the same resolution `.agents/denials.log` already uses:

```json
{
  "repo": "b-at-neu/port",
  "owner": "app",
  "since": "2026-10-06T14:02:11Z"
}
```

**Four read verdicts**, mirroring the desktop app's own `classifyOwnership` exactly, since both sides must agree on what the same bytes mean:

| Verdict | Condition | Effect |
| --- | --- | --- |
| `absent` | file not found, or `repo` names a different repository | the cockpit runs as always; the hook denies nothing |
| `app` | parses, `repo` matches, `owner: "app"`, `since` is a string | this cockpit stands down from every write and launches no stage agent — the app runs this checkout instead |
| `terminal` | same, `owner: "terminal"` | this cockpit runs as always — it is the one the record names, including a re-entrant start after a crash |
| `unreadable` | exists but unparseable, not an object, unknown `owner`, or missing `since` | stand down exactly as `app` would — a malformed record's only ambiguity is which side should run the checkout, and standing down is the one reading that cannot produce an unintended decision |

A record never expires — no `since` age is ever compared against a clock — because an expiry would produce a silent ownership transfer, which is a wrong decision dressed as a timeout. `owner` is free text for the report only, never liveness: nothing in this file may stand in for a heartbeat.

**The cockpit's own rule**: read the record at startup (`skills/pipeline/PREFLIGHT.md` → "Cockpit ownership") and again every tick (`skills/pipeline/SKILL.md` → the per-tick re-read). `absent` → write `{ repo, owner: "terminal", since }` and proceed, taking ownership the same way the app does on Run. `app` or `unreadable` → report and stop this session, scheduling no further wakeup — there is nothing left for this cockpit to do while that holds. `terminal` (including this cockpit's own prior write) → proceed exactly as before this ticket existed: every gate, every dispatch, every write.

**The hook's own enforcement** is the load-bearing half — see "Cockpit rules" → "Ownership rule" above for both arms. The cockpit's own stand-down is enforced twice for the same reason every other cockpit-class rule is: a prose rail is not enough on its own, and the hook is what actually denies when the model does not.

**Verdict `app` also changes how a protected-path edit routes** inside a stage session this app launches — see "Session-required tickets" → "App-owned repositories".

**The UI is the dispatcher precisely when it owns the checkout, never by default and never by inference from whether it is running.** Owning it moves every write this cockpit would otherwise make — human decisions and machine observations alike, with no further distinction by write kind. **The budget gate runs the same way regardless of which side owns the checkout**: the app runs `<commands.budget>` itself, with its own `--session desktop` — reset once at process start; sweep every poll, so the owner line's own session clause stays current. The two session logs (the cockpit's `budget-session.tsv`, the app's `budget-session-desktop.tsv`) never close each other's rows — a sweep closes only the rows its own caller does not vouch for — while the per-ticket `## Pipeline Cost` ledger comment stays shared, since both sides append to the same comment. A copy of `tools/budget.mjs` older than `--session` is reported on the owner line, never silently worked around; re-copy `tools/budget.mjs` over it (`/port:init` offers to).

### CI merge gate

> **Module: `approvalGate`.** Skip this section when the flag is false. Nothing else changes: `review-agent` still applies `approved` and the cockpit still announces it, but the merge gate is conversational rather than enforced.

The gate is on because the workflow file exists. It gates a pull request into `<integration>` that carries the marker (`port`, or `claude` on a legacy repository), a job-level condition. On an app-only repository that pull request merges once it has `approved` and none of `needs you` or the four non-terminal states (`planning`, `implementing`, `reviewing`, `revising`). A legacy repository blocks on its in-flight and gate labels. Names match case-insensitively. Every other pull request — human, dependency bot — gets a skipped check run, which GitHub counts as satisfied, so it merges on its own merits.

This is deliberately **fail-open**: a pipeline pull request without the marker is indistinguishable in CI from a human one and simply loses its gate. Nothing in the workflow can close that, so the mitigations live upstream, one per writer. The terminal `impl-agent` passes `--label "<labels.marker>"` at creation and the **ungated sweep** reports a tracked pull request missing it. The app writes `port` from the `pr-opened` hand-back, rewrites it on every mirror write, and reports a failed write under Label problems. The ungated sweep reads the same unconditional open-pull-request alias the duplicate-pull-request sweep also needs (#220) — only its own filter and report stay module-gated; the alias itself is fetched every tick regardless of `approvalGate`.

**Never narrow the workflow's trigger to exclude a pull request.** A workflow that never runs creates no check run, leaving a required check pending forever. For the same reason, the workflow is scoped to `<integration>` only — release pull requests into `<production>` carry no pipeline labels and must not be gated. In single-branch mode that carve-out is vacuous: every pull request targets `<integration>`, so every pipeline pull request is gated.

The gate is only *enforced* if the check is registered as required in a branch ruleset. Creating that ruleset is an administrative action the installer deliberately does not take; until it exists the gate is advisory.

### Branch refresh

Refresh is the one route for a stale branch: rebase it onto its base and force-push, with **no review reading, no bootstrap, no code edits, no new commits**. Reachable two ways:

- **Automatic** — the cockpit's dispatch gate, its approved re-verify, and `review-agent`'s own mergeability exit all read `mergeable: CONFLICTING` and route the pull request to `<labels.refreshBranch>` instead of `<labels.needsRevision>`, leaving its stage label — and `<labels.approved>`, if present — in place. See "The `<labels.approved>` carve-out" under "Check evidence".
- **Manual** — `refresh #N`, for any other reason a human wants a fresh push. Freeing a preview-deployment slot for a redeploy is one such reason, not the definition.

Both routes dispatch `revise-agent` in refresh mode (`revise-agent.md` → "Refresh mode"): fetch, rebase onto the base branch — resolving conflicts through the same **Rebase conflict protocol** (`RECOVERY.md`) as any other rebase — then force-push, skipping the push on a no-op rebase. Note that a refresh consumes no review cycle, since no review runs and nothing is counted.

Two further bounds, enforced by the cockpit — the exact constants live in `pipeline/SKILL.md`, not here: never refresh a head SHA this session already refreshed (escalate to `<labels.needsHuman>` instead), and a capped number of refreshes per tick and consecutive refreshes per pull request, past which a non-converging branch also escalates.

## Session-required tickets

**Some tickets cannot be handed to a dispatched agent at all, so stages 2 and 4 run in the operator's own session.** The mechanism is built around the *routing*, not the cause, so a new category reuses it by supplying a different reason.

**The harness denies a subagent's edits under `.claude/`, and settings cannot grant it back** — that restriction sits above project configuration, so there is nothing to fix in the permission model. An operator's **main session** is unaffected: reading an agent definition and acting on it spawns no subagent, so no subagent restriction applies. That asymmetry is the whole basis of this route.

The paths that trigger it come from `sessionRequiredPaths`, which defaults to `CLAUDE.md`, `.claude/**`, and `.claude/port.config.json`.

### What the determination covers

`plan-agent` scans the **whole plan** — `## Changes`, `## Implementation`, and `## Testing` — not just the changed-file list, because a write under `sessionRequiredPaths` is unreachable for a dispatched subagent by any route, even a transient one that gets reverted before the plan finishes. Two outcomes:

- **A deliverable touch** (`## Changes` / `## Implementation`) forces the whole-plan `SESSION REQUIRED` marker.
- **A verification-only touch** (the write appears only in `## Testing`) leaves the ticket dispatchable, and that one step is marked **operator-only** instead — `impl-agent` skips it, and it carries into the pull request's testing plan verbatim for the operator to run before merge.

This closes #55: a plan whose deliverables never touched `.claude/**` but whose testing steps did was classified plainly dispatchable, and the dispatched agent died on the permission prompt the first outcome above now prevents.

### The marker

One string, one rendering, both surfaces — **`SESSION REQUIRED`**, with the reason after the colon:

```
> **SESSION REQUIRED:** touches `.claude/**` — a dispatched agent can't edit those
```

| Surface | Written by | Where |
| --- | --- | --- |
| **Issue** | `plan-agent` | The plan block's slot (see **Detection**) — first non-empty line under `## Implementation Plan`, before `## Overview` |
| **Pull request** | `/port:implement` | The slot directly under `Closes #N` (see **Detection**) |

The literal string `SESSION REQUIRED` is the contract — **never reword it**; the reason after the colon is free text and is the part that generalizes. **There is deliberately no label.** The marker lives in the body on both surfaces, and the cockpit reads it from the `body` field of the trigger query it already runs, so the check costs no extra call and there is nothing to keep in sync.

### Detection

**Slot plus form, never a body-wide substring search.** An item is session-required only when its **marker slot** holds, as its first non-empty line, the canonical rendering `> **SESSION REQUIRED:** <reason>` at the start of the line, with a non-empty reason:

- **Issue slot** — the first non-empty line of the plan block, directly under the `## Implementation Plan` heading. (The plan is *appended* below the human-authored ticket, so the body's own first line is never the plan's — "first line of the body" is the wrong test.)
- **Pull request slot** — the first non-empty line after `Closes #N`.

**Both, or neither.** The words `SESSION REQUIRED` appearing anywhere else — prose explaining the mechanism, inline code, a fenced block, or the canonical rendering repeated further down — are not a marker. A ticket that *discusses* the marker (this one does) carries none at its slot and is not session-required.

**Fail open.** Slot absent, empty, or holding anything other than the canonical rendering → not session-required → dispatch normally. The two failure directions are not symmetric: a false positive stalls an item forever, silently — a trigger label at rest already looks exactly like normal in-flight work — while a false negative ends in one denied edit, a `BLOCKED:` relay, and one retry. When the slot is ambiguous, resolve toward the recoverable failure.

### The route

1. **Declare.** `plan-agent` emits the marker when the plan touches a matching path.
2. **Skip dispatch.** The cockpit finds it in the trigger query's `body` and **announces the command instead of dispatching**. The item keeps its trigger label.
3. **Run.** The operator opens a **named session** and runs `/port:implement <issue-or-pr-number>`. That skill resolves the stage from the item's labels, creates a dedicated worktree, follows the **unmodified** agent definitions plus a short list of subagent-only overrides, and repeats the marker in the pull request description. The override list lives in the skill and nowhere else — one place to drift, one place to check.

**What moves and what does not.** Only stages **2** and **4**. `plan-agent` and `review-agent` are read-only and work through `gh`, so stages 1 and 3 run unchanged — a session-required ticket is **not** out of the pipeline. A refresh is still dispatched too: a rebase and force-push edit no files, and a conflict inside a protected path is already on the never-touch list and escalates.

**The invariant this deviates from.** Everywhere else a trigger label means something is dispatching. A session-required item **keeps** its trigger label and is **never** dispatched. Recovery is unchanged, but the label alone no longer implies motion — which is why `status` has to call these out explicitly. Nothing else distinguishes one from an item that is genuinely mid-flight.

### App-owned repositories

When `.agents/cockpit.json`'s verdict is `app` (see "Cockpit ownership"), the route above is replaced by an in-app pause: `plan-agent` writes **no** whole-plan marker for a deliverable touch, and `impl-agent` attempts the protected write normally — the host's own `canUseTool` → `stagePolicy` check pauses it for the operator to approve, inside the stage's own worktree, rather than the agent refusing it. The guard hook passes a top-level agent session's protected edit through with no decision only on this verdict, so the pause can run; every other verdict denies exactly as above. Any other verdict (`absent`, `terminal`, `unreadable`) runs the unmodified route: the marker, the operator-only step, and `/port:implement`.

**Session naming.** These sessions are long-lived and several run at once, so launch each with the issue number in its display name:

```bash
claude -n "#503: operator config route"   # then, in that session: /port:implement 503
```

A running session **can** be renamed: `/rename <name>` works, and where a session-title tool is in scope a skill can set the title itself. So the cockpit hands over the launch command with the name pre-filled as a convenience, not a necessity — an operator who already has a session open renames it rather than starting a new one. The name always carries the **issue** number, and so does `/port:implement` itself (#281) — it resolves a ticket to its open pull request in revise mode, so the session name and the launch command never diverge.

Note the asymmetry when implementing this: a session-title **tool** can be called by a skill, while `/rename` is typed by the operator. A skill can never issue the slash command itself.

**Always in a worktree.** `/port:implement` never works in the main checkout, for two reasons: editing `.claude/` from the session that is *using* it mutates live configuration mid-task, and the ticket may be editing the very agent file the session is following. In a worktree the session reads its instructions from the installed plugin while every edit lands on the worktree copy, so the committed behaviour holds for the whole run.

## Check evidence

One shared contract, read by `review-agent` before it forms a verdict and by the cockpit before it calls a pull request merge-ready. Neither ever reads `gh pr checks`' exit code as the answer: `8` means pending, and `1` covers both "a check failed" and "no checks reported" — always re-read the rollup itself.

**Read and reduce.** `gh pr view <n> --repo <repo> --json headRefOid,statusCheckRollup`. The rollup carries one entry per **event**, not per check — the approval gate alone re-runs on every `labeled`/`unlabeled` event, so a pull request that has been through a few label changes can carry five or more entries for the same check name, and reading any but the newest is reading a stale answer. **Reduce to the latest entry per check name** (`.name` for a CheckRun, `.context` for a StatusContext — read as `(.name // .context)`) by `startedAt`, falling back to `completedAt` when `startedAt` is absent. Then read `(.status, .conclusion)` for a CheckRun or `.state` for a StatusContext, via the existing `(.conclusion // .state)` fallback.

**Concluded, green, and empty.** **Concluded** is `status == "COMPLETED"` (CheckRun) or `state != "PENDING"` (StatusContext). **Green** is `SUCCESS`, `NEUTRAL`, or `SKIPPED`; every other conclusion — `FAILURE`, `TIMED_OUT`, `ACTION_REQUIRED`, `STARTUP_FAILURE`, `ERROR`, `CANCELLED` — is **not evidence of passing** and blocks. **An empty rollup is pending, never green** — no checks reported is the absence of evidence, not its presence. A repository with no CI at all will therefore park every pull request here; that is a known, deliberately conservative limitation, not a bug to route around.

**Dispositions, generalized from the one derived carve-out (#246).** Every check name resolves to `blocking` (the default) or `infrastructure` through a **disposition map**, never a single derived name: the approval-gate excusal folds in first — only when `modules.approvalGate` is true, read `.github/workflows/approval-check.yml` (the path `/port:init` installs the module's workflow at) and take the single key under `jobs:` as the excused name, `source: 'approval-gate'`, derived from the file, never typed as a literal — then every `checks.<name> = infrastructure` entry from the repository's own `CLAUDE.md` (→ "CLAUDE.md overrides") folds in beside it, `source: 'CLAUDE.md'`. File absent, module false, and no override block → **no carve-out at all, and every red check blocks.** An `infrastructure` disposition is excluded from **verdicts and routing only** — it is always listed with its real conclusion and source wherever conclusions are reported, and a disposition entry that never appears in the reduced rollup is reported as `unmatched`, never treated as satisfied. **Zero evidence**: when every entry in the reduced rollup was excused, the verdict is `pending`, never green — a repository must show at least one `blocking` green check before a pull request reads ready.

**The head must not move.** Record `headRefOid` before any wait and re-read it after. A different SHA means the evidence belongs to a different diff, and no verdict formed against the old one is valid — the caller re-reads or bails out; see `review-agent.md` step 4 for the exact exit.

**Mergeability precondition, ahead of the wait.** Read `mergeable` in the same `gh pr view` call (`headRefOid,statusCheckRollup,mergeable`). `CONFLICTING` means GitHub cannot build a merge ref for this pull request, so its check rollup **never concludes** — not slowly, not eventually, never — because the workflows that would populate it never run against a diff GitHub cannot construct. Without this precondition, the empty-rollup-is-pending rule above would park a conflicting pull request through the full bounded wait and then hand it to `<labels.needsHuman>` after roughly 30 minutes, misreporting a mechanical fact (the branches diverged) as an unexplained check timeout. So `CONFLICTING` is read **before** the bounded wait and short-circuits it: no verdict is formed, no check is waited on, and the pull request is labelled `<labels.refreshBranch>` — in addition to its current stage label, never in place of it — with a `## Rebase required` comment explaining why (see `FORMATS.md` → "Rebase required" and "Branch refresh") — `review-agent` at its own exit, the cockpit at the dispatch gate and the approved re-verify. `UNKNOWN` never blocks this precondition: GitHub has not computed mergeability yet, which is normal on a freshly opened or freshly pushed pull request, and the caller proceeds as if `MERGEABLE` — the read itself is what triggers GitHub to compute it.

**Bounded wait.** `gh pr checks <n> --repo <repo> --watch --interval 30` under a Bash timeout of `600000` ms, at most **3** times (~30 minutes total). `--watch`'s own output shape is not part of the contract — never parse it; after each wait, re-read `statusCheckRollup` directly. A timeout is a `BLOCKED:`, never a pass: a repository with genuinely slow checks parks here rather than getting a wrong answer.

**Red on integration — no verdict, no cycle.** A red `blocking` check that also fails on `<integration>` is not a finding: no diff on this branch can fix it, and `revise-agent` could only skip it, leaving the head where it was for the zero-diff gate to escalate. `review-agent` therefore compares each red `blocking` check `C` of workflow `W` with `<integration>` before it forms a verdict:

- **Read.** One `gh api graphql` call for the last 5 commits of `refs/heads/<integration>`, each with its `statusCheckRollup` contexts, including `checkSuite.workflowRun.workflow.name` for a CheckRun. Reduce each commit to the latest entry per `(workflow, name)` by the rule above; a StatusContext matches on `context` alone.
- **Decide.** Walk the commits newest first. The first commit carrying a **concluded** entry for `(W, C)` decides: a non-green conclusion makes `C` **integration-red**, a green one does not. The latest completed run decides at that moment, even when a newer run on `<integration>` is still pending.
- **Unreadable fails toward today's behaviour.** No concluded entry within the 5 commits, a GraphQL error on the read, or a missing `<integration>` means `C` stays a Critical finding. A false excuse would hide a real failure, so an absent signal never excuses a red check.
- **Exit.** Any integration-red check means no `## Code Review` and no cycle consumed. `review-agent` posts `## Integration red` (`FORMATS.md` → "Integration red") and hands the pull request back to `<labels.readyForReview>`. Red checks that are not integration-red are listed under `Also red here:` and graded when review resumes.
- **Hold, not park.** The comment is the hold's only state, keyed to the head SHA. While it stands the cockpit and the desktop app dispatch nothing for the pull request and read `<integration>`'s copy of each named check. A missing name or an unreadable read **holds**, because dispatching would only repeat the exit.
- **Resume.** Once every named check is green on `<integration>`, the Refresh sweep rebases the pull request. A re-run would not help: a `pull_request` job replays its old merge commit, so only a rebase moves the head and ends the hold. A no-op refresh (the head did not move) meets the same-SHA guard and escalates.
- **Escalate.** A hold that outlives 24 hours escalates to `<labels.needsHuman>` with a `## Pipeline Escalation`, failing closed on the clock too: an unreadable clock escalates. `unblock #N` then offers **Refresh and re-review**, **Override review** (the `<labels.needsHuman>` clear lifts the hold for exactly one review) and **Cancel**.

**The `<labels.approved>` carve-out to the never-touch rail — exactly four authorising facts, three that remove it and one that does not.** The cockpit may touch `<labels.approved>` on a pull request **only** when it has just read, on that pull request's **current** head: a red conclusion — other than the excused check above — for a named check, `mergeable: CONFLICTING`, a stuck same-SHA refresh loop (see `SKILL.md` → "Refresh sweep" step 1, "Same-SHA guard"), **or** an operator's own message naming the pull request and stating a change (`revise #N: <the change>`, #288 — see `SKILL.md` → "Conversational commands"). **The red-check fact, the stuck-refresh-loop fact, and the operator fact all remove it.** The red-check fact routes to `<labels.needsRevision>` with `## Approval withdrawn` naming the check — or straight to `<labels.needsHuman>` when the check is the history-derived `audit-artifacts`, which grades the pull request's own review history and so cannot be changed by any revision. The stuck-refresh-loop fact routes straight to `<labels.needsHuman>` — the cockpit drops the label itself rather than dispatching `revise-agent`, since the whole point of the guard is that a refresh here is already known to change nothing; dispatching only to have `revise-agent` rediscover that and strip the label from inside a run that accomplishes nothing else would cost a full agent turn to reach the same outcome the cockpit can already see. The operator fact routes to `<labels.needsRevision>` too, with `## Changes requested` naming the change, posted **before** the label swap so the request survives even if the swap's own compare-and-swap then fails. **The conflicting fact never removes it** — it authorises *adding* `<labels.refreshBranch>` alongside the existing `<labels.approved>`, with a `## Rebase required` comment, since a clean rebase does not change the diff that was approved; only if `revise-agent`'s refresh mode has to actually resolve a conflict — the diff is no longer the one that was approved — does it withdraw the approval itself (see `revise-agent.md` → "Refresh mode"). These are the **sole** authorising facts for touching the label at all; none is a general licence to revisit terminal states. **The operator fact is the only one of the four the hook can observe**, so it is the only one the guard hook's gate rule (above) logs an audit line for; the other three are never guard-hook rules — the hook cannot observe "a check went red," "GitHub reports a conflict," or "this SHA was already refreshed this session," so the mechanical guard for those three is the layer-1 prose check plus the eval cases regression-testing each, not `agent-guard.mjs`.

**No scheduled rebase — on demand, from `mergeable`, only.** A rebase force-pushes and re-runs every check on a pull request, so refreshing every open one whenever `<integration>` moves would multiply CI churn to prevent a condition `mergeable` already reports exactly and for free. Pull requests are therefore rebased **only** when GitHub itself reports `CONFLICTING` — at the review dispatch gate, at the approved re-verify, or inside `revise-agent`'s own rebase step — never on a schedule and never because the base "might have moved." The one exception is a pull request held by `## Integration red`: it is refreshed once, when `<integration>`'s named checks turn green — still no schedule, and no rebase merely because the base moved. This is a decision, not an omission: it was considered and rejected for the CI-churn cost above, and is recorded here so it is not re-litigated.

**Zero-diff review.** A head SHA a `## Code Review` has already been submitted against gets no second cycle: before every `<labels.readyForReview>` dispatch the cockpit compares the newest review's `commit.oid` against the pull request's current `headRefOid` (see `SKILL.md` → "Zero-diff review gate"). Equal, with no `## Gate cleared` comment or `<labels.needsHuman>` label event newer than that review's `submittedAt` → escalate to `<labels.needsHuman>` instead of dispatching a review that would grade a diff it already graded. Such a clear authorizes exactly one more review against the same head — the next review resets the comparison by construction. **No head takes more than `MAX_REVIEWS_PER_SHA` (2) reviews:** the operator override and the check-only recheck compete for the one repeat, a head already carrying that many escalates to `<labels.needsHuman>` whatever a clear says, and `artifacts.mjs audit` fails only above the same constant, so the audit cannot fail from the pipeline's own behaviour. The way past the limit is a new head.

**Check-only hold.** When the newest review's body carries the `Blocked only by checks:` marker (written by `review-agent` only when every blocking finding is a red check), the gate holds the pull request at `<labels.readyForReview>` instead of escalating. It holds while a named check is unconcluded, or red inside `ZERO_DIFF_CHECK_HOLD_MINUTES` (120) of the review's `submittedAt`. Once every named check is green and nothing else in the rollup is red or pending, it dispatches `review-agent` once for that head. A named check missing from the rollup, an elapsed window, an unreadable clock, or a second review already on the head escalates exactly as above. It holds rather than escalating because the guard hook denies every `<labels.needsHuman>` removal the operator did not name, so a flake that reached `<labels.needsHuman>` could never clear itself. It re-reviews rather than promoting because only `review-agent` applies `<labels.approved>`. Before any review is dispatched, the tick reruns a red blocking Actions check once per head (`gh run rerun --failed`) and holds review until it concludes, so a flake usually never reaches review at all; `revise-agent`'s check-only re-run is the fallback for a check the tick cannot rerun. The desktop app passes the same check input and holds the same way.

This is a head-SHA rule in the same family as "The head must not move" above, checking the other side of the same fact: that rule protects one review's evidence from going stale mid-wait; this one stops a *second* review from ever being dispatched against a diff already graded.

**Raising `reviewCycleCap` vs. granting one ticket an extra cycle.** `reviewCycleCap` is a repository-wide, permanent setting — raising it in `.claude/port.config.json` uncaps every ticket's revision loop going forward, not just the one an operator is looking at. A per-ticket, one-shot override sits alongside it: `unblock #N` on a cycle-cap escalation offers **Grant one more cycle**, which writes a `## Gate cleared` comment carrying a `### Cycle grant` line (`FORMATS.md` → "Gate cleared") instead of the usual rebase-decision block. The effective cap for the cycle-cap check (`SKILL.md` → "Cycle cap", `TICK-PROSE.md` → "Cycle cap") is `reviewCycleCap` plus the count of such comments on that pull request — there is no separate counter to consume or reset: the extra cycle's own `## Code Review` brings the count back to the (raised) effective cap, so the next cap hit escalates as usual unless granted again.

