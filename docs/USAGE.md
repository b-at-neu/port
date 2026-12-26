# Using the pipeline

Install and adoption are in the [README](../README.md) — both are per-repository, and nothing is installed globally. This is the operator’s walkthrough for running it.

Reference material — the full label lifecycle and permission model in [plugins/port/docs/PIPELINE.md](../plugins/port/docs/PIPELINE.md), output formats in [FORMATS.md](../plugins/port/docs/FORMATS.md), and the recovery runbook in [RECOVERY.md](../plugins/port/docs/RECOVERY.md). This document points at them rather than repeating them.

## The shape of it

You talk to a cockpit. It talks to GitHub. Agents do the work.

```
/port:pipeline
```

Run this in its own session, on **haiku** if you can — recommended, not required — and in **`default` permission mode**, which matters more:

- **haiku is the recommendation**, because a tick is mechanical — one collapsed query, swap some labels, dispatch, relay. Spending a strong model on it is waste, and a stronger model is also more willing to improvise past the rails below, which is not a trade this stage needs to make. But a skill cannot set the session's model — by the time it runs, the session already is what it is — so this is genuinely your call; the startup report names whichever model you're actually running, as information, with no warning either way.
- **`default` mode**, because a stage agent's disallowed commands are denied by a `PreToolUse` guard hook regardless of this session's mode — but `default` keeps your own edits in this session from auto-accepting, so anything unexpected stays visible. Get this wrong and the pipeline still works, but you lose visibility into your own actions here. The startup report warns if `.claude/settings.json` sets anything else.

The startup line also names the resolved commit and, if it can compute one, how many commits behind the remote that commit is — a warning there means this session's running copy predates something merged to `<integration>` (or the marketplace `ref` it tracks) since it was installed. It is informational, not an error: nothing breaks mid-session, the cockpit just keeps following the rails it loaded at startup. Refreshing the install (`CONTRIBUTING.md` → "Refreshing a GitHub-sourced install by hand") and starting a **new** session is the only way to load what merged — an update never applies mid-session.

Leave the session open. It schedules its own wakeups and reports as things move — see "Pacing" below for how fast.

## Getting a ticket built

```
work on #142
```

It warns you if the ticket has unmerged blockers, asks whether you want to review the plan or auto-approve it, then assigns the ticket to you and starts planning.

**Review the plan for anything with a design dimension.** Auto-approve is for small fixes. The plan gate is the cheapest point to change your mind — after it, an agent writes code against whatever the plan says.

When the plan is ready the cockpit summarizes it and asks: approve, request changes, or discuss. Requesting changes sends your feedback back for revision, so you can iterate without leaving the conversation.

**A cheaper planner for bugs (desktop app).** Set `models.planLight` in `.claude/port.config.json` and tickets labelled `bug` plan on it. There is one way back to `models.plan` per ticket: the planner hands back by itself when the fix turns out large or risky, or you choose **Replan with …** on the plan review. Your feedback, if you typed any, goes to the new session as the reason. Without the key, every ticket plans on `models.plan`.

From approval onward it runs on its own: implementation in an isolated worktree, then review, then revision, looping until the findings are at or under the bar for that cycle. What blocks rises as cycles go on, so the first pass polishes everything and later passes only stop for real problems.

Then the pull request is labeled `approved` and the cockpit tells you which checks it's asserting are green — a pending check is announced as not merge-ready yet, never glossed over. **You merge on GitHub.** The pipeline never merges — that gate is absolute.

If a check on an approved pull request goes red afterward — the base moved, or the check re-ran — the cockpit routes it back to `revising` on its own, comments naming the check, and revision dispatches automatically. That's one case the pipeline touches an approved pull request without you asking first; the other is you asking directly — `revise #142: <the change>` sends it back with your request posted and revision dispatched in the same breath. Everything else about an approved pull request is left alone until you merge it.

## Talking to the cockpit

Intent, not syntax. These all work:

| Say | Effect |
| --- | --- |
| `work on #142` | Opt a ticket in, claim it, start planning |
| `status` | Live state — everything in flight, everything waiting on you |
| `pause #142` | Add `needs you`; nothing more happens to it |
| `retry #142` | Clear its dispatch-log entry so it dispatches again from wherever it stalled |
| `unblock #142` | Clear a `needs you` gate deliberately; nothing else can |
| `revise #142: <the change>` | Send an approved pull request back with your change; it stays approved otherwise |
| `drain` | Finish what is in flight, start nothing new |
| `resume` | Start ticking again |
| `stop #142` | Halt one item and reset it so it can be retried |
| `halt` | Drain, stop every running agent, reset their labels |

`status` re-runs its query live rather than reading from memory, so it is trustworthy after a long session.

## Pacing

While anything can move on its own — an agent running, an item about to dispatch — the cockpit polls every ~4.5 minutes and never backs off. Once everything left is waiting on a human (a plan to approve, an `approved` pull request to merge, a `needs you` gate), it backs off a step each tick with nothing new to report: ~4.5, ~9, ~18, then ~30 minutes, and holds there.

**This means a label change you make by hand while the cockpit is fully idle can take up to 30 minutes to be noticed**, not 4.5. That is a deliberate trade — a resting cockpit polling every 4.5 minutes forever burns API calls to catch an event that is, by definition, waiting on you anyway — and the cockpit never goes quiet altogether: it keeps scheduling wakeups indefinitely, because it is the only thing that would ever notice an item back at queued. The moment anything changes — a completion, a merge, a removed `needs you` — it resets to the fast cadence immediately. Say anything to it, or clear the `needs you` that holds it, and the next tick picks it up without waiting for the backoff to expire.

## When something needs you

Four things come back to you, and only these:

- **The plan gate** — approve, revise, or discuss.
- **A blocker.** Implementation hit something the plan did not cover. The cockpit relays the question and sends your answer back to the same agent, which picks up where it stopped.
- **A question during planning.** Same relay, earlier stage. The planner is instructed never to guess.
- **`needs you`.** Review and revision failed to converge within the cycle cap (unconditional — it fires however clean the latest review was), a rebase hit a conflict too ambiguous to resolve safely, or a review would grade a diff it already graded (a clean bounce that never moved the head). The pipeline stops and waits.

Anything else is reported, not asked.

## Tickets an agent cannot be given

Some tickets touch paths the harness will not let a subagent edit — `.claude/**` and `CLAUDE.md` by default, configurable via `sessionRequiredPaths`. Their plan carries a `SESSION REQUIRED` marker, and the cockpit **announces instead of dispatching**. When only a *verification* step needs such a path, the ticket still dispatches, and the plan marks that one step operator-only for you to run before merge.

Nothing moves until you run it yourself, in a **separate** session:

```bash
claude -n "#503: short name"
# then, in that session:
/port:implement 503
```

The cockpit hands you that command with the name filled in. It has to be a separate session because the cockpit needs to keep ticking, and a long implementation in it would stall everything else.

Review still runs normally afterwards — a session-required ticket is not outside the pipeline, only its implementation step is.

## Starting from a feature rather than a ticket

In the app, open **Backlog** and choose **New ticket**, then describe the feature or paste a bug report. A Scope session opens in the same shape as below, and its tickets appear in the Backlog when it finishes. For a Linear repository the button needs the Linear API key, set on Repositories.

In a terminal, run:

```
/port:scope <description>
```

Either way it is a conversation, not a form, in five steps. Each one ends only when you approve it, and nothing is created before the last:

1. **Reading.** What it understood the idea to be, who it affects, and what existing behaviour it touches.
2. **Specifics.** Questions, one at a time, until the constraints and success criteria are settled.
3. **Build proposal.** For a major feature only (its call, which you can overrule): components, data flow and trade-offs.
4. **Mockups.** For a change users will see: one HTML mockup per screen or state.
5. **Sized breakdown.** Pull-request-sized sub-tickets in dependency order, each with its estimated files and lines.

In the app's Code tab each mockup shows inline. In a plain terminal the skill names each mockup's HTML path. It captures a PNG of each with a local Chrome, Chromium or Edge. With none installed, it asks you to save a screenshot to the path it names. The approved PNGs are published and shown on the epic and on each UI sub-ticket.

It deliberately leaves them **unassigned** — `work on #N` is what claims a ticket. Until then they sit in the backlog, and the cockpit's unowned sweep keeps them visible.

Run this on a strong model. It is the highest-leverage thinking in the pipeline, and every later stage amplifies whatever it decides.

## Taking tickets from Linear

A repository can take its tickets from Linear instead of GitHub issues. Pull requests, CI and branches stay on GitHub.

1. Open the repository's page in Settings → Repositories, then the **Tickets** tab.
2. **Save key.** port checks the key with Linear, then stores it encrypted for every Linear repository. On Linux without a keyring, set `LINEAR_API_KEY` before starting port instead.
3. **Choose a team**, then read the **Setup check**. **Create missing** adds missing states and labels. Fix anything else in Linear, because port never renames, retypes or moves one.
4. Turn off the pull-request automations the check warns about in the team's Linear settings. Keep the one on merge.
5. **Open config PR**, then merge it. New tickets come from Linear once the change is on the default branch. Finish the tickets already in flight first, since they stay GitHub issues.

The terminal cockpit (`/port:pipeline`) does not run a Linear repository. `/port:scope` and the tracker CLI create Linear tickets when `LINEAR_API_KEY` is set. The reference is in [`LINEAR.md`](../plugins/port/docs/LINEAR.md).

## Standards

`/port:analyze` reads the codebase and proposes an `ENGINEERING.md`: conventions it found, inconsistencies for you to settle, improvements to approve or drop. It shows you the whole rule set before writing anything.

This matters more than it looks. `docs.engineering` is what implementation builds toward and what review cites — a repository without it gets a pipeline working from the plan and the surrounding code alone.

A repository's own `CLAUDE.md`, if it has one, is read by every stage and outranks `docs.engineering` on conventions — the more specific, human-authored document wins. It cannot change `commands.*` or any other pipeline mechanic; those stay config-only, exactly as before.

It also **files findings as tickets rather than fixing them**, which is the point: a ticket gets a plan, a review, and a pull request. The analysis identifies work; the pipeline does it.

After recommending plugins, it proposes **repository-specific skills** generated from two archetypes — a scaffolder and an auditor — filled from what actually recurs in your codebase, never from a stack-generic template. Only what nothing else already covers, one confirmation per skill, landing in your own `.claude/skills/` where it stays editable.

Re-run it as the codebase evolves. It diffs against the existing document rather than regenerating, so decisions you already made survive.

## Housekeeping

Agents leave worktrees under `.claude/worktrees/`. The cockpit runs the plugin's own `worktrees.mjs` and reclaims one automatically **the same tick** its issue or pull request merges or closes, plus a startup sweep and a general per-tick pass for anything left over — no confirmation needed, because it only ever removes a worktree that is provably done or holds nothing not already on the integration branch.

What it deliberately never force-removes on its own: a **locked** worktree, a **dirty** one (uncommitted changes), or an **unresolved** one (no correlation to a real issue or pull request, and not provably safe either). It reports each with a reason and, for a locked one, the exact unlock command. When these accumulate, or to force-delete an untracked directory git isn't tracking at all:

```
/port:worktree-clean
```

This skill drives the same reclamation script interactively — review the classified table, then unlock, force-clear dirty candidates, and purge orphan directories, each with its own confirmation. The script falls back to a plain filesystem delete whenever `git worktree remove` itself fails partway (a long path or a file still held open, both common on Windows), so a populated dependency tree that used to defeat even a forced remove no longer needs a separate manual recipe.

The desktop app's Worktrees tab covers the locked, dirty and orphan cases too, one worktree at a time, each behind its own confirmation: **Unlock and reclaim** a finished locked worktree, **Discard changes and reclaim** a finished dirty one, and **Delete** an untracked directory. A locked worktree whose work is still open offers no button. Unresolved worktrees stay with `/port:worktree-clean`. If the tab says the repository's worktree script predates forced reclaim, re-run `/port:init` to update it.

A separate problem accumulates in Claude Code's own plugin cache, not this repository: deleting or moving a project that installed port at `local`/`project` scope never removes that install record, so it keeps pinning its version directory under `cache/port/port/<version>/` forever — the documented 14-day sweep only fires on an orphan marker, and no marker is ever written for a record whose project is simply gone. This is per-machine, not per-repository, so one run covers every project the machine has ever installed port into:

```
/port:plugin-cache-clean
```

## Signing in to GitHub

```
/port:sign-in
```

Shows a code to enter at `github.com/login/device`, then keeps the sign-in fresh across sessions. It covers every repository on the machine, and the same skill signs out.

Uninstalling the plugin deletes the sign-in, so sign in again after a reinstall. That includes applying a new pin from `/port:init`, which removes the plugin first.

## Releasing

```
/port:release
```

Works out the next version from what has merged since the last release, recommends a bump with its reasoning, opens the release pull request with a ticket-led changelog, then watches until you merge it — that merge is what ships the release — and drafts the GitHub release and tag as changelog and provenance, after showing you the notes for approval.

Run it once. It schedules its own re-checks, so if a session ends, invoking it again resumes from wherever things stand.

## When it stalls

`status` first — it will usually show the item sitting at a label with nothing dispatching for it.

The common causes, in rough order of likelihood:

- **Paused, mid-flight, or waiting at a gate.** A `needs you` item waits for you; `retry #N` clears the dispatch-log entry of one that stalled.
- **Not listed at all.** It is unassigned, or belongs to another operator — every query is filtered to your assignee. The unowned sweep reports these; `work on #N` claims one.
- **Marked `SESSION REQUIRED`.** Nothing will ever dispatch for it. Run `/port:implement`.
- **An agent stopped with `BLOCKED:`.** A clean stop by design. Resolve it and retry.
- **The cockpit is fully idle, fully backed off.** A label change you make by hand can then wait up to 30 minutes before it's noticed, not the usual ~4.5 — the ladder holds at that ceiling only once everything left is waiting on a human, and any observed change resets it to the floor immediately. Not a stall.

The full symptom-to-fix table is in [RECOVERY.md's recovery runbook](../plugins/port/docs/RECOVERY.md#recovery-runbook).

Because all durable state is in labels, changing a label on GitHub is always a valid way to intervene. The next tick acts on whatever the labels say.
