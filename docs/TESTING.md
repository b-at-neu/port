# Testing the plugin

This plugin is almost entirely prompts, which makes it easy to change confidently and wrongly. Three layers, deliberately separated by cost.

## Layer 1 — static checks

```bash
node scripts/checks.ts
```

No dependencies, no plugin install, no model calls. Runs in seconds, in an agent's worktree before it pushes, and in CI's `run-static-checks` job on every pull request, matrixed across `ubuntu-latest`, `macos-latest`, and `windows-latest` with no install step — the empty `node_modules` in that job is what makes the dependency-free invariant an executed assertion rather than a comment (`scripts/` is TypeScript, type-stripped at load by Node's own runtime — no toolchain needed to run it, only to type-check it). This is the only thing an agent runs before pushing; `.github/workflows/checks.yml` runs three further jobs CI-only: `run-schema-fixtures` (ubuntu only, full JSON Schema validation), `run-scripts-typecheck` (ubuntu only, `pnpm typecheck:scripts` — real type checking, which needs a toolchain a dispatched agent's worktree never has), `run-plugin-validate` (ubuntu only, `claude plugin validate ./plugins/port --strict` — built into the CLI, so nothing extra to install beyond it), and `run-app-checks` (the same three-OS matrix, `apps/desktop`'s typecheck/lint/test/build, which also runs the v8 coverage gate on ubuntu: per-file 90% branch thresholds on the pure pipeline modules, with the overall summary report-only — see CONTRIBUTING.md → "Working on the desktop app" for why it stays out of `commands.checks`). `run-visual-check` (#317, `.github/workflows/visual.yml`, ubuntu only) runs on every pull request, but the job itself is path-filtered to `apps/desktop/**` and the toolchain root files by a `changes` job; the always-concluding `visual-required` gate is the check branch protection requires. It runs `pnpm screenshots` and uploads the `screenshots` and `visual-failures` artifacts — also out of `commands.checks`, since the command launches Electron. `desktop-package.yml` (#335/#336) builds installers and smoke-tests the packaged binary (`smoke:packaged`) on pull requests targeting `main` plus `workflow_dispatch` — no push trigger (#583), since the release pull request's own run already covers every commit `dev` carries; the packaged smoke spec (`apps/desktop/tests/smoke/packaged.spec.mts`) launches the real electron-builder output with fixtures off and asserts a clean launch, mount, and quit. The same job also builds a separate fixture-enabled smoke copy (`dist:smoke`, into `dist/smoke/`) and runs the visual capture against it on all three OSes, uploading `packaged-screenshots-<os>`; the release build's `audit-bundle.mjs` scans its asar's main-process JS for fixture data, and fails when the update metadata (`latest*.yml`, blockmaps) or a packaged `app-update.yml` is missing or points at the wrong repository. `desktop-release.yml` rebuilds the same installers at a release tag, on `release: published` or `workflow_dispatch` with a tag, and attaches them with their update metadata to the release — the only workflow with `contents: write`.

The release corridor's own network-aware verdict (#275) is not among these — it runs separately, in `release-corridor.yml`, on push to `dev`/`main` only, since it needs `gh` and layer 1 must stay offline.

**`claude plugin validate` is additive, never a replacement for the hand-rolled frontmatter checks above.** It covers `plugin.json` schema and `hooks/hooks.json` validity more thoroughly than layer 1 does, but it needs the `claude` binary — exactly the toolchain a dispatched agent's worktree never has, and exactly why layer 1's own component checks stay: trading a check every agent runs *before* pushing for one that only runs after would be a net loss in coverage where it matters most.

**These guard against silence.** A skill or agent whose frontmatter is malformed is *absent* from Claude Code's component inventory rather than reported as an error, so nothing complains — the component simply is not there. Same for a hook.

**Guards live in their topic module, on the check block they describe, never a shared registry file.**

Each rule is worth testing by breaking it deliberately. If a check cannot be made to fail, it is not a check.

The script reports full schema validation as **skipped**, because a draft 2020-12 validator is a dependency and the script must run where none is installed. CI does that part.

**Every guard-adding pull request stays out of this file.** A guard's own description lives on the check block that pins it, and a duplicated-content pin lives the same way (`docs/ENGINEERING.md` §2) — never restated here in prose, which is what regrew `docs/TESTING.md` into a hub after #217 first relieved it (#255).

## Desktop app unit tests

- Unit tests mirror `src/` under `apps/desktop/tests/unit/`: `src/main/sessions/reader.ts` → `tests/unit/main/sessions/reader.test.ts`.
- Shared data, fakes and helpers used by more than one test live in `apps/desktop/tests/fixtures/`. A helper used by one test stays in that test.
- Tests import source with `@/…`, never `../`. vitest reads tests from two roots: `tests/unit/` and `tests/scenarios/`.
- A scenario in `tests/scenarios/` drives one flow through `createTestContext` and real `src/main` code. It fakes only the adapters (GitHub, git, the hosted-session store, the clock) and asserts the final ticket record, its label mirror and the fake-side effects, never the order of calls. Nothing under `src/main` is mocked.

## Desktop E2E flows

The workflow runs on every pull request through a `changes` → `run-e2e` → `e2e-required` chain: `changes` diffs the pull request against its base, `run-e2e` runs only when desktop paths changed, and `e2e-required` (`if: always()`) fails when E2E failed, was cancelled, or `changes` itself failed, and passes when E2E succeeded or was skipped. `e2e-required` is what branch protection requires.

`apps/desktop/tests/e2e/` (#442) runs the **real, built** desktop app — fixtures off, real `registerIpc()` — with every `gh`/`git`/`node`/`claude` call routed to one fake CLI (`tests/e2e/fake/cli.mjs`) instead of the host's own binaries. GitHub reads, which go over HTTP rather than through `gh`, reach the same fake as `gh e2e-http <request JSON>` and come back as `{ status, headers, body }`, so no network is ever touched. It drives the app with Playwright's Electron support, asserting both the recorded calls and the resulting screen: clicks, dialogs, and IPC round-trips that no unit test or the visual harness's screenshot-only capture ever exercises.

This is CI-only (`.github/workflows/e2e.yml`, a three-OS matrix) and never named in `commands.checks` — it builds and launches Electron, which an agent's own check run must never do. Run it locally with `pnpm e2e` (`pnpm --filter @port/desktop e2e`, which builds first).

To add a flow:

1. Build its scripted state with `sandboxState` (`tests/e2e/fake/state.mts`) — the only way a flow writes `fake-state.json`.
2. Drive the UI by role or label (`page.getByRole(...)`), the same as the rest of the suite, never a CSS class a later refactor would break.
3. Assert both `calls()` (every `gh`/`git` invocation the fake recorded, in order) and `state()` (the fake's own mutated copy of the scripted issues/pulls) through the `E2EApp` the harness (`tests/e2e/harness/app.mts`) returns, plus the resulting screen.
4. Script every new call shape the flow needs in `cli.mjs` — an unscripted `gh`/`git` call exits 1 with `fake: unscripted <command> <args>` on stderr, and the flow's own assertion against an incomplete `state()` is what surfaces it as a failure.

## Layer 2 — artifact assertions on real runs

The output formats live in `FORMATS.md` prose and, until now, were asserted nowhere. The one that matters most is the review heading — the cockpit **counts** occurrences of the literal `## Code Review` to derive the cycle number, so renaming it silently breaks the cycle cap and the escalating bar, with no error anywhere. That is why the literal prefix is asserted separately from the rest of the heading.

`plugins/port/tools/artifacts.mjs` is the one executable statement of these patterns. Two modes read from the exact same constants, so there is nothing to keep in sync between them:

```bash
node plugins/port/tools/artifacts.mjs check commit .temp/commit-msg.txt --issue 149      # one artifact file, offline
node plugins/port/tools/artifacts.mjs check pr-body .temp/pr-149.md --issue 149
node plugins/port/tools/artifacts.mjs check review .temp/review-65.json --cycle 1
node plugins/port/tools/artifacts.mjs check withdrawn .temp/withdrawn-196.md
node plugins/port/tools/artifacts.mjs check rebase-required .temp/rebase-required-196.md

node plugins/port/tools/artifacts.mjs audit 65      # audit named pull requests
node plugins/port/tools/artifacts.mjs audit         # the 5 most recent, plus the parked sweep
node plugins/port/tools/artifacts.mjs audit --limit 10
```

**`check <kind> <file>` is the earlier net, not a second layer.** It is what `commands.artifacts` points the three stage agents at: each validates the file it just wrote — a commit message, a pull request body, a review payload — before producing it, so a malformed one fails in the worktree seconds after it is written instead of after `<labels.approved>`. It is offline: no `gh`, no network, no config read, and it works in any worktree, including one with no `.claude/port.config.json`. A repository with no Node leaves `commands.artifacts` null and gets no production-time validation at all — `audit` below is then the only net.

**`audit [<pr>...] [--limit <n>]`** now runs on every push (`opened`/`synchronize`) as well as at `<labels.approved>`, unchanged in what it asserts either way. Needs `gh` and a login; no model calls. This repository's own pull requests are the fixtures — no sandbox repository to maintain, and no stubbed `gh` whose fidelity has to be trusted.

| Assertion | Source |
| --- | --- |
| Body opens `Closes #N`, carries `## Summary` / `## Changes` / `## Testing plan` / `## Automated checks`, and the testing plan is a real `- [ ]` checklist | Pull request description format |
| Every review heading is `## Code Review — Cycle <n> · <approved\|needs revision\|blocked — checks pending>` with a counts line under it, cycles running 1..N | Reviews and revisions |
| An `## Approval withdrawn` comment names both a check and a 7–40 character hex SHA | Check evidence — the `<labels.approved>` carve-out |
| A `## Rebase required` comment names both a base branch and a 7–40 character hex SHA | Rebase required |
| Commit subjects are `#N <imperative lowercase>`, under 80 characters, no trailing period, with a `Co-Authored-By:` trailer | Commit messages |
| At most one stage label, beside at most one of the refresh pair — a refresh deliberately leaves the other labels in place, so that pair is the one sanctioned co-presence; a merged pull request keeps no trigger or in-flight label; and the closing issue carries at most one issue stage label | Label lifecycle — "Branch refresh" |
| Nothing under `.temp/` or `.agents/` in the diff | Operating rules |
| The closing issue has an `## Implementation Plan`, and the marker is read at its slot — the plan block's first non-empty line and, on the pull request, the first non-empty line under `Closes #N` — matching on both surfaces or neither, with the canonical rendering never repeated outside either slot | Session-required tickets |
| An operator-only testing step on the issue plan reaches the pull request's testing plan | Session-required tickets |
| Reviews sharing one `commit.oid`: two is a note (the operator-authorized zero-diff re-review), three or more is a failure | Zero-diff review |

**A pull request without the `port` marker is skipped, never failed.** A human or dependency-bot pull request is not a deviation, and the marker is what makes one the pipeline's.

**Dependabot pull requests are outside the artifact rules.** They never carry `port`, so `audit` skips them, the approval check skips them, and their commits and bodies keep Dependabot's own format rather than `#N` / `Closes #N`. A human reviews one directly on GitHub and merges it once every required check is green (`run-static-checks`, `run-app-checks`, `run-plugin-validate`, `run-scripts-typecheck`). A Claude Code CLI bump that turns `run-plugin-validate` red is fixed in the plugin in a follow-up ticket before the pull request merges, never silenced. Never add `port` to a Dependabot pull request: that would put it through the artifact rules, which its commits cannot pass.

**Items parked in an in-flight label are notes, never failures.** An agent may legitimately still be running, and this layer cannot tell the difference.

Each rule is worth testing by breaking it deliberately — change the expected review heading to `## Code Audit`, re-run against a real pull request, and confirm it fails. A check that cannot be made to fail is not a check.

**When a format changes deliberately, this audit is the thing that must change with it.** It encodes `PIPELINE.md` prose, so the prose and the script are one edit, not two.

**The audit workflow may now be registered as a required check.** It used to run only on `labeled`, so requiring it left the check pending forever on every pull request that never reached `approved` — a pending required check explains nothing, which is worse than a failing one. Widening the trigger to `opened`/`synchronize` alone would not have fixed that: the job-level `if:` still gated the whole job, and a job skipped by its own `if:` is the one shape that leaves a required check unreported. The narrowing moved to the one step that reads `labeled`, so every event this workflow subscribes to now concludes the job — layer 1 pins the widened trigger, the step-level (not job-level) `if:`, and the retired warning's absence.

**A required check must come from a job that always concludes.** Use a workflow-level `paths:` filter or a job-level `if:` only on a job the ruleset does not require, and gate it behind an `if: always()` job. `e2e.yml` and `visual.yml` do exactly that (`e2e-required`, `visual-required`), and layer 1 (`desktop-packaging`) pins the shape. Ruleset `21115403` requires the two gate jobs, not `run-e2e` or `run-visual-check`.

## Forensics — behavioural assertions on transcripts

Layer 2 asserts on **artifacts** — pull requests, labels, review bodies — what the pipeline *left behind*. It cannot see what a dispatched agent actually *did*: a killed or quota-exhausted agent looks identical to a slow one, a `for`-loop timeout looks like a deliberate partial label change, and a permission dialog reaching the operator leaves no artifact at all. The forensics engine (#123) reads the session tree instead — `~/.claude/projects/<encoded-cwd>/` — and asserts on agent behaviour directly.

```bash
node scripts/port-forensics.ts report                                              # every session this repository's cwd owns
node scripts/port-forensics.ts report --session <uuid> --since 2026-09-01T00:00Z
node scripts/port-forensics.ts report --json
```

`scripts/lib/transcript.ts` is `scripts/`'s **only** JSONL parser and record classifier — pinned against `apps/desktop/src/main/sessions/transcript-entries.ts`'s own deriver by a shared case table (`apps/desktop/src/main/sessions/transcript.cases.json`), so the two readers can never silently disagree about what a record means. `scripts/port-forensics/classify.ts` holds the six assertions as pure functions; `scan.ts` is the engine's only I/O; `gh.ts` is its one read-only `gh api graphql` call (the orphan assertion's in-flight label read).

| Assertion | Fails toward |
| --- | --- |
| Termination class (`quota`/`operator-stop`/`truncated`/`terminal`/`unknown`) — there is no persisted `status: killed`/`status: failed` anywhere in the on-disk format, so every class is derived from an observable record shape | An unclassifiable ending is `unknown`, named with its last record's kind — never folded into `terminal` (reads as clean) or `truncated` (reads as a crash) |
| Every dispatched agent (`toolUseResult.status === 'async_launched'`) produced a `task_status` attachment | **Not computable**, never a fabricated failure count, when the session carries zero `task_status` records — an era that predates the attachment type |
| No in-flight-labelled item lacks a correlated agent showing a terminal turn | Reports only — the engine has no write path at all |
| No `gh`/`git` call inside a `for`/`while`/`until` loop, and no Bash call hit the tool timeout | Complements the `PreToolUse` guard hook: the hook prevents, this detects what the hook missed |
| Every stage agent that hit a guard-hook denial (a tool-result opening `port: `) hands back a final message that the app's own hand-back rule classifies as blocked — a line opening `BLOCKED:` outside a fence | Matched at a line start, outside fences, in the handed-back text only (never thinking, never earlier turns) — the literal string appears thousands of times in prompts and prose and would pass vacuously as a substring; the rule is pinned to `utils/stage/handback-text.ts` |
| Quota exhaustion is grouped by `resetsAt`, not reported as N independent crashes | — |

**Exit codes**: `0` clean · `1` at least one finding, or a malformed `--session`/`--since` · `2` the session tree could not be read at all — never `0` findings, which an operator reads as clean.

**Never in `commands.checks`.** It reads a machine-local path outside the repository and shells out to `gh`, meaningless in CI and unavailable to a dispatched agent's own worktree — the same placement layer 2's own `audit` and the trajectory record's own `report` establish for operator-facing tooling that needs a real machine to run against. `scripts/checks/evals.ts` pins the absence mechanically, alongside the eval and audit bans it already holds.

Every transcript byte is untrusted data: parsed and classified, never interpreted as instructions and never executed. `excerpt` (`scripts/lib/transcript.ts`) is the one chokepoint for transcript-derived text reaching a finding — sanitize, then cap at 200 characters with an `omittedChars` count — and a live agent's transcript is never read into an agent's own context; this engine reports counts and short excerpts only, run by the operator or the cockpit's tick, never inline in a dispatched agent's prompt.

| Check | Source |
| --- | --- |
| Every case in both decision-case tables (`scripts/port-forensics/cases/*.json`) resolves and passes | `scripts/checks/forensics.ts` |
| `usesShellLoop`/`targetsGhOrGit` (reimplemented, not imported, since `scripts/` may not depend on a shipped path's internals) agree with `plugins/port/hooks/lib/command-rules.mjs`'s own originals, both directions | `scripts/checks/forensics.ts` |
| The item-correlation stage list is pinned against `plugins/port/agents/`'s real basenames and `apps/desktop`'s own `PORT_STAGE_AGENTS`, both directions | `scripts/checks/forensics.ts` |
| Read-only: no mutating `gh` subcommand, no `--jq`, no `shell: true`, no second child process spawn, no whole-transcript dump flag | `scripts/checks/forensics.ts` |
| No sanitizer reimplemented outside `scripts/lib/transcript.ts`; no `running`/`alive`/`isLive`-named identifier | `scripts/checks/forensics.ts` |
| `commands.forensics` never appears in `commands.checks` | `scripts/checks/evals.ts`, `scripts/checks/forensics.ts` |
| The fixture tree (`scripts/port-forensics/fixtures/`) exercises `scan.ts`'s resolve and degrade paths, and `report.ts`'s own orchestration end to end | `scripts/checks/forensics.ts` |

## Layer 3 — behavioural evals

```bash
claude plugin eval port@port-dev --scaffold --ablation with-without                                  # whole suite
claude plugin eval port@port-dev --scaffold --ablation with-without --case analyze-refuses-to-edit-source
claude plugin eval port@port-dev --scaffold --ablation with-without --tag init
```

Static checks cannot tell you whether a prompt *works* — whether the model actually refuses to edit source, or presents the rule set before writing. That needs running it, which costs money, so this layer is deliberate.

`claude plugin eval` is built for exactly this: `evals/**/case.yaml` with graders, `--runs` for variance, `--threshold` for a CI exit code, and **`--ablation with-without`**, which runs a no-plugin baseline arm and reports the score delta. **The flag is mandatory on every invocation, not a default to rely on** — the delta, never the absolute score, is the reported result, since a case the base model passes unaided is measuring Claude, not port. That only holds when each case reaches its rule **only through the plugin's own entry point** (a skill command or a dispatched agent), never by reading the prompt file directly — otherwise the without-arm is handed the very rule it is supposed to be measured without, and the delta undercounts.

It is currently **early-access gated**. Until access lands, cases are authored anyway: they are just files, and writing them forces you to say what each prompt is actually supposed to guarantee. The cases, the graders, the schema's provenance, and the verbatim gate message are in [evals/README.md](../evals/README.md). Everything statically knowable about them is checked by layer 1, for free, so a broken case surfaces without an API key.

**When they run:** manually while iterating on a prompt, and in CI only on pull requests touching `plugins/port/agents/**` or `plugins/port/skills/**` — so a prompt change cannot merge unevaluated while a docs or schema change stays instant.

**Never in `commands.checks`.** That list is what `impl-agent` runs before pushing, so evals there would mean every dispatched agent spawning its own model runs — recursive, slow, and paid for on every ticket. Layer 1 enforces this mechanically, for both the evals and the layer 2 audit.

## Trajectory record

The pipeline's own two evaluation tiers — end-to-end (`evals/`) and component-level (`scripts/checks/`) — say nothing about what actually happened during a real run: how long a stage took, how often something got denied, which ticket looped, whether the cockpit was even ticking. That is the trajectory-level tier this section adds (#187), sitting between the two: not a static assertion and not a scored eval, but a machine-readable record of production runs, built on the tick engine (`commands.tick`) that already computes every tick decision deterministically.

**Two local files, both gitignored (`.agents/` already is):**

- `.agents/events.jsonl` — one JSON line per tick-engine event: `run-start` (from `start`), `tick` (from `plan`), `tick-commit` (from `commit`). Rotates only at `start`, never mid-tick, at an 8 MB cap — two generations, ~16 MB ceiling.
- `.agents/denials.log` — unchanged, deliberately **not** widened or rotated (its format already has three readers — the guard hook, the cockpit, and the desktop app — and rotating it would silently truncate the desktop's history). The tick record instead consumes it as a source: each tick's delta folds into that `tick` event's own `denials` field.

**The reader:** `node scripts/port-tick.ts report [--since <iso>] [--run <id>]` — read-only, local-only, no `gh` call. Answers this ticket's four questions directly: stage duration by model (`dispatches.byStage`/`byStageMedianSeconds`), failures/denials/escalations (`ticks.incomplete`/`blind` + `denials` + `escalations`), cycles per ticket (`items[].reviewCycles`), and whether the cockpit was ticking (`cadence.gaps`). An absent `.agents/events.jsonl` reports "nothing recorded", never a zero-filled report or a crash — durations are always derived from tick boundaries (±270s), never a precise per-dispatch figure, which is what `commands.budget`'s own ledger (#188) is for.

**Never in `commands.checks`.** It reads a gitignored path absent from a dispatched agent's worktree and from CI, the same placement layer 2's own `audit` establishes for operator-facing tooling that needs a real repository to run against.

| Check | Source |
| --- | --- |
| `tick-cases` covers the three new decision families (`events`, `denials`, `report`), same as every other pure tick-engine module | `scripts/checks/tick.ts` |
| Write-only rail: nothing but `port-tick.ts` and `report.ts` itself imports `events.ts`/`report.ts`; `events.ts` exports no `read`/`parse`-named function | `scripts/checks/tick-events.ts` |
| `formatEvent`'s envelope contract: parses as JSON, carries `v`/`ts`/`runId`/`repo`/`kind`, no raw newline, caps at 8 KB with `truncated: true` | `scripts/checks/tick-events.ts` |
| `DENIAL_DECISIONS` equals `agent-guard.mjs`'s own logged decisions, both directions | `scripts/checks/tick-events.ts` |
| The 8 MB rotation cap is a literal | `scripts/checks/tick-events.ts` |
| `SKILL.md` names `<commands.tick> start` and `--live`; `TICK-PROSE.md` carries the moved "Denial report" section | `scripts/checks/tick.ts` |
