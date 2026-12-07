---
name: init
description: Install the port agent pipeline into this repository — detect its toolchain, choose which subsystems to enable, write port.config.json, merge the permission lists into .claude/settings.json, create the label vocabulary, optionally install the CI merge gate, and offer to generate engineering standards from the codebase. Idempotent; nothing is written without confirmation. Manual only. Usage: /port:init
disable-model-invocation: true
allowed-tools: Read, Write, Edit, Glob, Grep, AskUserQuestion, Bash(gh label *) Bash(gh issue list *) Bash(gh issue edit *) Bash(gh pr list *) Bash(gh pr edit *) Bash(gh api repos/*) Bash(gh repo view *) Bash(git branch *) Bash(git remote *) Bash(git rev-parse *) Bash(node --version) Bash(claude plugin marketplace remove *) Bash(claude plugin marketplace add *) Bash(claude plugin install *)
---

# Initialize a repository for the port pipeline

Run this once, from inside the repository you are adopting.

**This skill exists because a plugin cannot ship permission rules.** `permissions.allow` and `permissions.deny` live only in user or project settings; a plugin's own settings file supports just a couple of unrelated keys. But that allowlist *is* the pipeline's safety model — a `PreToolUse` guard hook denies a dispatched agent's call against whatever is (or is not) allowlisted, so without it installed **no agent can do anything at all**. Installing it is load-bearing, not convenience.

## Ground rules

- **Nothing is written without confirmation.** This touches permissions, CI, and repository labels — all things the operator should see before they change.
- **Idempotent.** Re-running on a configured repository only **verifies** by default — read-only, nothing written. Rewriting needs the explicit **Reconcile** choice, and even then reconciles rather than duplicating: no doubled permission entries, no duplicate labels, no second copy of the workflow.
- **Report honestly.** Say what changed, what was left alone because it already existed, and what the operator must still do themselves.
- **Never invent configuration.** If detection cannot determine something, ask. A guessed check command produces an agent that fails every run for a reason nobody can see.

## 0. Pre-flight

```bash
git rev-parse --show-toplevel
gh repo view --json nameWithOwner,defaultBranchRef
```

Stop if this is not a git repository, or has no GitHub remote.

**If a `port.config.json` exists at the repository root instead**, it predates the move into `.claude/`. Migrate it with `git mv port.config.json .claude/port.config.json` so history follows the file, say that you did, and continue into the **verify-only** pass below from the migrated config. Nothing reads the root location any more, so leaving it there would silently break every agent.

**If `.claude/port.config.json` already exists, this repository is already configured — run verify-only.** Read-only, writes nothing, and stops unless the operator chooses otherwise. Report five facts:

- **The committed marketplace entry** — `.claude/settings.json`'s `extraKnownMarketplaces.port`: present, `source.ref` set, `autoUpdate: true`.
- **The committed `ref` against the newest release** — resolve the newest published tag with step 4's own `gh api repos/b-at-neu/port/releases/latest --jq .tag_name` and its fallback rules, and compare it to the committed `ref`.
- **This machine against the committed pin** — §9.5's machine facts, read-only; nothing is written from here.
- **Label colours** — how many pipeline labels still carry a colour listed in their `previousColors`, read once with `gh label list --json name,color --limit 200`, with each label's name resolved from config. A label on any other colour is the repository's own and is not counted.
- **The label vocabulary** — `appOnly` in the config. `true` reports "Labels: app (7)". Otherwise report "Labels: old set (17). Migrating moves this repository to the 7 app labels and makes it app-only — the terminal cockpit stops working here."

Then ask one `AskUserQuestion` (header `Already configured`):

- **Stop here** *(recommended unless the machine drifted)* — ends the run; nothing is written.
- **Fix this machine only** *(offered only when the machine disagrees with the committed pin and that pin is `main` or a `v<semver>` tag; recommended whenever offered)* — runs §9.5 against the committed ref and writes nothing in the repository.
- **Recolour labels** *(offered only when the label-colour count is above zero)* — runs only step 5's recolour branch against the labels on GitHub and writes nothing in the repository.
- **Migrate to the new labels** *(offered only on an old-set repository)* — runs §5.5 and stops.
- **Reconcile, rewrite settings** — continues into step 1, exactly like today's full run. On an old-set repository, §5.5 runs in place of step 5.

Do not silently overwrite an existing configuration — writing anything still needs the explicit **Reconcile** choice.

## 1. Detect

Gather, without writing anything:

- **Branches** — `git branch -r` and `git rev-parse --abbrev-ref HEAD`. Classify the branch model: **two-branch** when a long-lived branch distinct from the default exists, **single-branch** when the default is the only long-lived branch. Report which was detected. In single-branch mode, state plainly, before proposing anything: "Only one long-lived branch here: `<default>`. I can adopt this as a single-branch repository — feature pull requests target `<default>`, and there is no release flow. I will not create a second branch for you." Keep the current branch from this pass — step 10's report reuses it rather than looking it up again.
- **Toolchain** — read the manifest and lockfiles the repository actually has, and list the available scripts. **Do not assume a package manager**; a repository may have none.
  - **Propose the repository's declared scripts, not ad-hoc invocations.** A repository with a `lint` script gets that script — not a direct call to whatever binary you guess it wraps. The script is what its authors maintain and what CI runs; a direct invocation drifts from both the moment either changes.
  - **A check with no backing script is proposed by asking, never assumed.** A repository with no type-check script may simply not have that check. Inventing one produces an agent that fails every run, and — worse than failing — fails by *prompting*, because an invented command is usually one the allowlist does not cover.
- **Existing checks** — read `.github/workflows/` to see what CI already runs. A check the pipeline runs locally should match something CI enforces, or the agent's green run means nothing.
- **Branch protection** — `gh api repos/<owner>/<name>/rulesets`. An empty result is the common case and drives the `approvalGate` default below.
- **Existing labels** — `gh label list`, so the report can distinguish created from already-present.
- **Existing settings** — `.claude/settings.json` if any, to merge rather than replace.

Report what you found before proposing anything.

## 2. Choose the branch model, then the modules

**Only when step 1 detected a single long-lived branch**, ask the branch-model question first, before any module question, with `AskUserQuestion` (header `Branch model`):

- **Single branch — `<default>`** *(recommended)* — "`branches.production` is null and `modules.release` is off. `/port:release` will refuse; releasing is whatever you already do by hand. Every pipeline pull request targets `<default>`."
- **Two branches** — "I need an integration branch distinct from `<default>` before I can write a two-branch config. Create one, then re-run `/port:init`." Choosing this **stops the run**; it never creates the branch itself.

In single-branch mode, `modules.release` is `false` by construction and the `release` question below is **not asked**.

Ask about each remaining `modules` flag with `AskUserQuestion`, presenting the detected default as the recommendation and stating what the flag actually does.

| Flag | Recommend | Because |
| --- | --- | --- |
| `approvalGate` | **off** when no ruleset protects the integration branch | The check would never be required, so the workflow is pure noise. Say plainly that with no ruleset the gate is advisory either way. |
| `release` | on, **skipped in single-branch mode** (forced `false`) | Most two-branch repositories want an integration-to-production promotion flow. |
| `scope` | on | Cheap, and only used when invoked. |

The answers decide which of the remaining steps run at all.

## 3. Write `.claude/port.config.json`

From `${CLAUDE_PLUGIN_ROOT}/templates/port.config.json`, filled in with the detected values and the module choices, written to `.claude/port.config.json`. Show it in full and confirm before writing.

**First, check the path is not ignored:**

```bash
git check-ignore -v .claude/port.config.json
```

If it is ignored, **stop and explain** rather than writing it. The config has to be committed: it travels into dispatched agents' worktrees, and an ignored one means every agent reports the repository as unmanaged and halts. Tell the operator which `.gitignore` rule is responsible — `check-ignore -v` names the file and line — so they can narrow it. A repository that ignores all of `.claude/` usually wants to ignore `settings.local.json` and the worktree root, not this.

Set `docs.engineering` to a path only if that file **exists and says something real**; the same condition applies to `docs.design`. Leave either null otherwise — pointing it at an empty skeleton makes review cite a document with no content. Step 9 offers to fill both in properly, and sets each field itself if the operator accepts.

**Validation is mandatory, not conditional. Never write a config that does not validate.** Check it against the schema at the `$schema` URL the config template carries, with a validator if one is available; if none is, walk the schema by hand and confirm every field's type and shape. A config that fails validation is a config every consumer misreads.

**Three coherence rules, all hard stops:**

- **Null `production` requires an explicit `modules.release: false`.** The schema rejects a null `production` paired with `release: true` or with `modules` omitted (`release` defaults to true), so single-branch mode always writes both together.
- **A string `production` must differ from `integration` after defaults are resolved.** `integration ?? "dev"` compared against `production ?? "main"` — the schema cannot compare sibling values, so this is caught here or nowhere. On a match: "`branches.integration` and `branches.production` both resolve to `<name>`. Set `production` to null for single-branch mode, or name a distinct production branch — two identical values read as a mistake at every use site." Stop; do not write.
- **A `tracker` of `linear` needs `ticketPrefix` set to its team key:** an uppercase letter, then up to six uppercase letters or digits (`ENG`). On a mismatch, name the field and the value and give the reason: "must be set to the Linear team key (for example ENG) when tracker is linear", or "`<value>` is not a Linear team key: use 1–7 uppercase letters or digits, starting with a letter (for example ENG)". Any `tracker` other than `github` or `linear` is refused the same way: "must be one of: github, linear". Stop; do not write.

Get `commands.checks` right in particular: its items are **objects** with a required `run` and an optional `fix` —

```json
"checks": [{ "run": "npm run lint", "fix": null }]
```

— **not bare strings.** A list of strings still parses as JSON and still looks plausible, so nothing downstream complains; every consumer reading `entry.run` simply gets `undefined`. This has already shipped once.

Also confirm `repo` matches the detected remote.

## 3.5. Reconcile `CLAUDE.md` against the port defaults

Import-time reconciliation (#246, `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "CLAUDE.md overrides") — a repository's pre-existing conventions get identified and documented now, never negotiated ad hoc mid-pipeline later.

**No repository-root `CLAUDE.md`** (never `~/.claude/CLAUDE.md`) → say so and write nothing. Every overridable category runs on the port default.

**Present** → read it. For each overridable category (`checks`, `labels`, `states`, `branches`, `models`, `modules`, `reviewCycleCap`, `concurrency`, `sessionRequiredPaths`) look for a stated convention contradicting the value just written to `.claude/port.config.json` in step 3 — a review-cycle expectation, a renamed branch, a check the repository already treats as informational. For each contradiction found, ask with `AskUserQuestion` (header the category name):

- **Keep your rule** — writes a `port-overrides` entry into `CLAUDE.md`, the reason drawn from the operator's own words, never invented.
- **Keep the port default** — writes nothing, and states plainly that the repository's own `CLAUDE.md` prose now disagrees with the pipeline until the operator reconciles it by hand.

A pre-existing `port-overrides` block is **re-validated and reconciled, never rebuilt**: every existing entry is kept unless the operator says otherwise, and any line the parser refuses is reported, never silently dropped. `commands.*` and `extraAllow` are never offered — the permission surface stays schema-only, no exception, so a `CLAUDE.md` convention naming either is reported as unresolvable outside this flow.

## 4. Merge the permission lists

Read `${CLAUDE_PLUGIN_ROOT}/templates/permissions.base.json` and merge into `.claude/settings.json`:

**You own exactly three things in this file: `permissions.allow`, `permissions.deny`, and the `extraKnownMarketplaces` entry for the marketplace this plugin came from.** Merge key-wise into the existing document and **preserve every other top-level key byte-for-byte** — including any *other* marketplace entry. Never rebuild the file from a template plus a permissions block.

This is not tidiness. Installation is per-repository, so this same file carries the plugin's own declarations. The `port` entry you own must be exactly this form:

```json
{
  "extraKnownMarketplaces": {
    "port": {
      "source": { "source": "github", "repo": "b-at-neu/port", "ref": "<tag>" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": { "port@port": true },
  "permissions": { ... }
}
```

**Resolve `ref` before writing, from the plugin's newest published release — never a branch name:**

```bash
gh api repos/b-at-neu/port/releases/latest --jq .tag_name
```

**Use `gh api`, not `gh release`**: this skill's `allowed-tools` grants `Bash(gh api repos/*)` and not `Bash(gh release *)`, so this keeps the tool scope unwidened. On success, `ref` is that tag. On a 404, an empty result, or a non-zero exit — no release has been published yet — `ref` is `main`, the release branch. **Never leave `ref` unset.** Keep `autoUpdate: true` regardless: it is harmless under an immutable tag, and it is what lets a later re-pin take effect on the next session.

**Why:** an entry with no `ref` at all tracks whatever `b-at-neu/port`'s default branch is at that moment. The README's documented command carries `@main`, but a bare `claude plugin marketplace add b-at-neu/port --scope project` typed from memory still produces this unpinned form — so the pin above is what makes the installed version a decision rather than a coincidence, whichever way the entry arrived.

Write it even when reconciling an entry that already exists but is missing `ref` or `autoUpdate`, and **write it even when the resolved `ref` is unchanged from what is already there.**

**A `ref` change is called out in words, too, naming both values — the settings diff below is not enough on its own.** Never write a ref change silently. Use, verbatim, substituting `<tag>` (the ref just resolved) and `<old-tag>` (the ref already in the file):

- narrowed → `Marketplace pin: port ref main → <tag>. main tracks the release branch; the tag pins you to exactly what was published.`
- moved → `Marketplace pin: port ref <old-tag> → <tag>. This changes which version of the pipeline this repository runs; §9.5 applies it to this machine; it loads on your next session.`
- first pin → `Marketplace pin: port ref unset → <tag>. Unset tracked b-at-neu/port's default branch; this pins you to its last published release.`
- no release yet → `b-at-neu/port has no published release yet — pinning ref to main, its release branch. Marketplace pin: port ref unset → main.`
- unchanged → `Marketplace pin: port ref <tag> (unchanged).`

**`ref` pins the plugin's own repository (`b-at-neu/port`), not the managed repository's `branches.production`.** These are unrelated values that happen to share a name — reading the latter would be actively wrong, and it is why the value above is resolved from `b-at-neu/port`'s own releases rather than from anything in `.claude/port.config.json`. This is also why a single-branch repository (#54, where `branches.production` is null) needs no special case here: this field never reads that config in the first place.

Drop `enabledPlugins` or `extraKnownMarketplaces` entirely and you have **uninstalled the plugin that is currently running this skill** — `/port:init` disables itself partway through, and the symptom looks like the plugin vanishing rather than like a bad merge. `hooks` is the same story. Anything you did not put there, leave alone.

Then, within the two lists you do own:

- Substitute `{{integration}}` and `{{production}}` into the push-deny rules, and `{{packageManager}}` into the package-manager entries. **If the repository has no package manager, drop those entries**, and **if `branches.production` is null, drop its three `{{production}}` push-deny entries the same way** — never leave a literal placeholder, since an unsubstituted pattern matches nothing and silently grants nothing.
- Append `extraAllow` to the allow list.
- **Union with what is already there. Never drop an existing entry**, even one that looks redundant; it may be load-bearing for something outside the pipeline.
- Deduplicate exact repeats.

**Show the diff and confirm before writing.** This is the single most consequential file this skill touches.

Show it as a **diff against the current file**, not as the proposed contents — and **call out any removal explicitly in words**, separately from the diff. A diff that silently drops two keys is easy to approve while reading the permission entries you asked for, so the confirmation cannot be the only thing standing between a mistake and a written file. **A `ref` change is called out in words the same way** — see above — and never written silently.

### Then check the commands against the allowlist you just built

You write the config and the allowlist in the same run, so you are the only thing positioned to notice a mismatch. **Verify that every `commands.bootstrap` and `commands.checks` entry matches an allow pattern.**

A command matches only if it **starts with an allowlisted binary**. `Bash(npm *)` does not cover `npx` — they are different binaries, and this exact pair has already shipped a repository whose every check prompted on every run. In `default` mode the operator approves them forever; for a dispatched agent the guard hook **denies** them outright, so the agent can never reach a green check and never pushes.

**Every allow entry you add for a `commands.*` command carries a trailing ` *`, never the bare form (#205).** The trailing wildcard matches both the bare command and the command with any suffix; the bare form matches only itself. This has already shipped wrong once: `Bash(node <check-script>)` with no wildcard matched the configured check and nothing else, so every `2>&1 | tail -N` an agent appended to limit output was denied outright. §7, §7.5 and §7.7 below are instances of this same rule — they already write `Bash(node scripts/port-artifacts.mjs *)` and `Bash(node scripts/port-worktrees.mjs *)` with the wildcard.

**An unmatched command is a hard stop**, resolved one of two ways:

- **Pick a command that is already covered** — usually the repository's own script, which is the better answer anyway.
- **Add an allow entry for that specific tool**, such as `Bash(npx tsc *)`, and record it in `extraAllow` so a later reconcile keeps it.

**Never widen to bare `Bash(npx *)`.** That is not a permission for one tool; it is a general package-execution primitive handed to every agent, which is exactly why the base list omits it. A trailing ` *` after the full command (`Bash(npx tsc *)`) is a wildcard on that command's own arguments and output redirection, not on the binary — the two are not the same kind of broadening.

**On a reconcile, an existing narrow entry shadowing a `commands.*` command gets its wildcard form added alongside it — never removed.** Step 4's existing rules already make this safe with no special case: "Union with what is already there. Never drop an existing entry" keeps the narrow form in place, and "Deduplicate exact repeats" keeps a second reconcile from doubling the wildcard form once it exists.

## 5. Create the labels

Read `${CLAUDE_PLUGIN_ROOT}/data/labels.json` and create the subset whose `module` is `core` or an **enabled** module. Use the configured name from `labels` (the marker and the gate) or `states` (the five states) where the repository overrode it, used verbatim.

**A repository that already carries the old label set on open items goes through §5.5 instead of this step** — creating the seven beside the old ones would leave every open item on labels that no longer mean anything.

Read the existing colours **once**, up front: `gh label list --json name,color --limit 200`. Then, for each label, matched case-insensitively by its resolved name:

- **Absent** — create it:

  ```bash
  gh label create "<name>" --color "<color>" --description "<description>"
  ```

- **Present, colour equals the current default** (case-insensitive) — report `already current`.
- **Present, colour is in the entry's `previousColors`** — port coloured it, so recolour it and report `recoloured`:

  ```bash
  gh label edit "<name>" --color "<color>"
  ```

- **Present with any other colour** — the repository coloured it itself. Leave it alone and report `custom colour kept`, with the `gh label edit "<name>" --color "<color>"` line that adopts the palette.

**Never touch a description**, and never recolour a label port did not colour — a repository's own same-named label keeps its colour. Every name comes from the resolved configuration, never a literal. Report created, recoloured, already current, and custom colour kept separately.

## 5.5. Migrate to the new labels

Moves a repository from the old 17-label set to the seven in `${CLAUDE_PLUGIN_ROOT}/data/labels.json`, in place. The old set is in `${CLAUDE_PLUGIN_ROOT}/data/labels.legacy.json`, frozen for this step. It never removes a label from an item, and it deletes no old label until every item is verified. A run that stops before the delete leaves the old labels in place with the successors added, and re-running is safe because adds are idempotent.

1. **Precondition.** Run `git rev-parse --path-format=absolute --git-common-dir` and Read `.agents/cockpit.json` from that directory's parent. `owner` must be `"app"` and `repo` must match the config's. Otherwise stop and write nothing: "Migrating needs the port app to own `<repo>` first, so no ticket loses its stage. Open it in the app, let it finish one poll, then run `/port:init` again." The app must already hold every ticket's stage, because the seven labels cannot be seeded back into 17 stages.
2. **Resolve names.** The old names are the old defaults with the config's `labels` and the `CLAUDE.md` overrides applied. An old override carries over only to its one-to-one successor: `marker` to `labels.port`, `needsHuman` to `labels.needsYou`, `inProgress` to `states.implementing`, and `planning`, `reviewing`, `revising`, `approved` to the `states` key of the same name. Every other override is dropped, and the report names each one.
3. **Show the plan and confirm once** with `AskUserQuestion` (header `Migrate labels`): the renames, each old label's open-item count, the deletions, and the config and `CLAUDE.md` edits. Nothing is written before the answer.
4. **Rename** with `gh label edit "<old>" --name "<new>"` for each one-to-one pair whose old name exists and whose new name does not, so every attachment follows the label. The pairs are the old marker to `port`, `in progress` to `implementing`, and `needs human` to `needs you`. If the new name already exists, treat the pair as an add in step 6.
5. **Create** whichever of the seven are still missing, by step 5's own `gh label create` form.
6. **Add successors** to every open issue and pull request, never removing a label:

   | Old label | Successor |
   | --- | --- |
   | `ready`, `plan changes requested`, `planning` | `planning` |
   | `plan review` | `planning` and `needs you` |
   | `plan approved`, `in progress` | `implementing` |
   | `blocked` | `implementing` and `needs you` |
   | `ready for review`, `reviewing` | `reviewing` |
   | `needs revision`, `revising`, `refresh branch`, `refreshing` | `revising` |
   | `needs human` | `needs you` |
   | `approved` | `approved` |
   | `auto plan`, `pr opened` | none: the app's store holds auto plan, and the pull request's own state is mirrored onto its issue |

   Read each old label's open items with `gh issue list --label "<old>" --state open --json number --limit 500` and the `gh pr list` equivalent. Write one `gh issue edit <numbers> --add-label "<successor>"` per successor, and one `gh pr edit <number> --add-label "<successor>"` per pull request. Every name here is the resolved name from step 2, never a literal.
7. **Verify.** Re-read every old label's open items and confirm each carries its successors. On any miss, stop before deleting and name the items: "Stopped before deleting any old label: #12, #40 don't carry `implementing` yet. Re-run `/port:init` to retry; nothing was removed."
8. **Delete** each old label that has no same-name survivor with `gh label delete "<old>" --yes`.
9. **Recolour** the seven by step 5's `previousColors` branch.
10. **Config.** Write the carried `labels` and `states`, remove the old keys, and set `appOnly: true`; the result must validate against the schema before it is written. Rewrite the `port-overrides` block's old `labels.<key>` entries to their successor paths, or drop them and report it.
11. **Workflows.** Re-render an installed `approval-check.yml` and `artifacts.yml` through steps 6 and 7 on the new names.
12. **Report** what was renamed, what was added per label and item, what was deleted and recoloured, and which overrides were carried and dropped.

## 6. Install the CI gate

*Only when `approvalGate` is enabled.* Copy `${CLAUDE_PLUGIN_ROOT}/templates/approval-check.yml` to `.github/workflows/approval-check.yml`, substituting the integration branch and these names:

- `{{markerLabel}}` is the resolved `labels.port`, and `{{approvedLabel}}` is the resolved `states.approved`.
- `{{blockingLabels}}` is the `labels.json` entries whose `role` is `in-flight` or `gate`, in file order, using the configured names verbatim, one per line. By default that is `needs you`, `planning`, `implementing`, `reviewing`, `revising`. Indent every continuation line to the placeholder's own indentation — the value sits inside a YAML block scalar whose indentation is stripped before the shell ever sees it, so a flush-left continuation line collapses the list into one word.

The workflow existing is what turns the gate on. `port` goes on every pipeline pull request either way, and on its own it gates nothing.

If the file already exists, diff it rather than overwriting, and ask.

*When `approvalGate` is off* and `.github/workflows/approval-check.yml` already exists, render nothing and report: "`.github/workflows/approval-check.yml` is still installed, so merges are still gated even though `modules.approvalGate` is off. Delete it to turn the gate off." Never delete it yourself.

## 7. Install the artifact validator

`commands.artifacts` gives the three stage agents a production-time check on the commit, pull request, and review formats they write — the same patterns the layer 2 audit asserts, run before the artifact is committed rather than after. Installing it needs Node.

```bash
node --version
```

**No Node, or the operator declines** → leave `commands.artifacts` null, install nothing, and say plainly in step 10's report that the agents will produce the strict format above but nothing validates it locally.

**Node present and the operator accepts:**

- Copy `${CLAUDE_PLUGIN_ROOT}/tools/artifacts.mjs` to `scripts/port-artifacts.mjs`.
- Copy `${CLAUDE_PLUGIN_ROOT}/templates/artifacts.yml` to `.github/workflows/artifacts.yml`, substituting `{{artifactsCommand}}` with `node scripts/port-artifacts.mjs`, `{{markerLabel}}` with the configured marker label name, and `{{approvedLabel}}` with the configured approved label name.
- If either file already exists, diff it rather than overwriting, and ask.
- Set `commands.artifacts` to `"node scripts/port-artifacts.mjs"` in `.claude/port.config.json`.
- Add `Bash(node scripts/port-artifacts.mjs *)` to **both** `.claude/settings.json`'s `permissions.allow` and `.claude/port.config.json`'s `extraAllow`, so a later reconcile keeps it.

## 7.5. Install the worktree reclamation script

`commands.worktrees` gives the cockpit one deterministic call for reclaiming finished pipeline worktrees, instead of a per-tick prose procedure that never executed reliably (#144). Installing it needs Node, under the **same gate** as step 7's artifact validator — do not ask about Node twice; reuse the answer from that step.

**No Node, or the operator declined step 7** → leave `commands.worktrees` null, install nothing, and say plainly in step 10's report that worktrees will accumulate under `.claude/worktrees/` and `/port:worktree-clean` is the only reclamation.

**Node present and the operator accepts:**

- Copy `${CLAUDE_PLUGIN_ROOT}/tools/worktrees.mjs` to `scripts/port-worktrees.mjs`. If it already exists, diff it rather than overwriting, and ask.
- Set `commands.worktrees` to `"node scripts/port-worktrees.mjs"` in `.claude/port.config.json`.
- Add `Bash(node scripts/port-worktrees.mjs *)` to **both** `.claude/settings.json`'s `permissions.allow` and `.claude/port.config.json`'s `extraAllow`, so a later reconcile keeps it.

## 7.6. Install the budget script

`commands.budget` gives the cockpit a per-ticket dispatch ceiling (`budget.wallClockMinutes`) and cost reporting, instead of no visibility into what a ticket costs at all. Installing it needs Node, under the **same gate** as step 7 — do not ask about Node twice; reuse the answer from that step.

**No Node, or the operator declined step 7** → leave `commands.budget` null, install nothing, and say plainly in step 10's report that nothing measures or bounds ticket cost — `reviewCycleCap` still bounds review loops only.

**Node present and the operator accepts:**

- Copy `${CLAUDE_PLUGIN_ROOT}/tools/budget.mjs` to `scripts/port-budget.mjs`. If it already exists, diff it rather than overwriting, and ask.
- Set `commands.budget` to `"node scripts/port-budget.mjs"` in `.claude/port.config.json`.
- Add `Bash(node scripts/port-budget.mjs *)` to **both** `.claude/settings.json`'s `permissions.allow` and `.claude/port.config.json`'s `extraAllow`, so a later reconcile keeps it.

## 7.7. Install the tracker CLI

`commands.tracker` gives `/port:scope` one vendor-neutral way to create tickets, so the skill never names a vendor. Installing it needs Node, under the **same gate** as step 7 — do not ask about Node twice; reuse the answer from that step.

**No Node, or the operator declined step 7** → leave `commands.tracker` null, install nothing, and say plainly in step 10's report that `/port:scope` refuses to create tickets until it is installed.

**Node present and the operator accepts:**

- Copy `${CLAUDE_PLUGIN_ROOT}/tools/tracker.mjs` to `scripts/port-tracker.mjs`. If it already exists, diff it rather than overwriting, and ask.
- Set `commands.tracker` to `"node scripts/port-tracker.mjs"` in `.claude/port.config.json`.
- Add `Bash(node scripts/port-tracker.mjs *)` to **both** `.claude/settings.json`'s `permissions.allow` and `.claude/port.config.json`'s `extraAllow`, so a later reconcile keeps it.

## 8. Bootstrap ignores

Ensure `.gitignore` covers `.agents/`, `.temp/`, and the worktree root `.claude/worktrees/`. Append only what is missing.

## 9. Offer the codebase analysis

The repository is usable at this point, so this is the last thing asked and the only optional one.

`docs.engineering` is the highest-leverage field in the configuration: all four stage agents read it and `review-agent` cites it as a review dimension. `/port:analyze` fills it by reading the codebase and proposing standards — conventions inferred from the code, inconsistencies put to you as decisions, improvements approved individually. **When the repository has a real interface, it also produces a design document and sets `docs.design`** the same way — a repository with no interface, or barely any, gets neither, stated plainly rather than silently skipped. It also recommends plugins that suit the stack, and — after the plugin search finds nothing already covering it — proposes repository-specific skills generated from what actually recurs in the codebase, landing in `.claude/skills/` one confirmation each.

Ask whether to run it now.

- **Accepted** → read `${CLAUDE_PLUGIN_ROOT}/skills/analyze/SKILL.md` and follow it end to end. It writes both documents and sets `docs.engineering`/`docs.design` itself, so do not write either here. **Pass on what detection already found** in step 1 rather than making it re-derive the stack.
- **Declined** → leave `docs.engineering` and `docs.design` null and **say what that means**: the stage agents will work from the plan and the surrounding code, and review will have no standards document to cite. Then note that `/port:analyze` can be run at any time.

**Declining is a genuinely supported path.** The analysis is slow and asks real questions, and an operator who just wants the pipeline running would rush exactly the decisions that matter most. State the consequence once and move on — do not press it.

## 9.5. Apply and verify the pin

Placed last on purpose. `claude plugin marketplace remove` uninstalls, which can replace or delete the `${CLAUDE_PLUGIN_ROOT}` this skill reads templates and `analyze/SKILL.md` from. Nothing after this step reads `${CLAUDE_PLUGIN_ROOT}`, and step 10 only reports.

**Machine facts** (also used by step 0's verify-only pass) are read from the plugins directory four directory levels above `${CLAUDE_PLUGIN_ROOT}`, the same derivation PREFLIGHT step 3 uses:

- (a) `known_marketplaces.json`'s `port` record has `source.source == "github"`, a `source.repo` equal to `b-at-neu/port` (case-insensitive), and a `source.ref` equal to `<ref>`.
- (b) `installed_plugins.json` has a `port@port` record at `project` scope whose `projectPath` is the repository root.
- (c) That record's `gitCommitSha` equals `gh api repos/b-at-neu/port/commits/<ref> --jq .sha`.

**Skip this step and state the reason** in any of these cases:

- The cwd is under `.claude/worktrees/`. The install rule would deny the calls below, so print the commands to run from the main checkout instead.
- `<root>/.claude-plugin/marketplace.json` declares `port` and the registered source is a `directory` at `<root>`. That is the self-hosting dev loop, and repointing it would break it.
- `${CLAUDE_PLUGIN_ROOT}` is not a cache install, or the registry is unreadable. There is nothing verifiable to repoint.
- All three facts already hold. Say `matches, nothing to apply` and stop here.

Otherwise ask (header `Plugin pin`): **Apply to this machine now** *(recommended)* or **Skip, print the commands**.

**To apply:**

- Read a snapshot of `.claude/settings.json`.
- From the repository root, one call each: `claude plugin marketplace remove port`, then `claude plugin marketplace add b-at-neu/port@<ref> --scope project`, then `claude plugin install port@port --scope project`.
- A non-zero exit from `remove` is noted, not fatal — `add` repoints the name regardless. A non-zero exit from `add` or `install` stops the sequence and reports the remaining commands.
- Re-read `.claude/settings.json`. If it differs from the snapshot, Write the snapshot back and say so: `the CLI rewrote .claude/settings.json; restored what I wrote in step 4`. The CLI never decides the committed entry's shape.
- Re-check the three machine facts. **Never report the pin applied until all three hold.** On a mismatch, name the fact, show expected against found, and print the commands. This fails closed on the success claim: a fact that cannot be checked is reported as unverified, never as applied.

**Report, exact copy, substituting `<…>`:**

- Applied: `Applied: this machine now runs b-at-neu/port@<ref> (<sha>), project scope. Start a new session to load it.`
- Not applied:
  > ⚠️ Pin not applied: `<registered ref | install record commit | project-scope record>` is `<found>`, expected `<expected>`. Run these from `<root>` yourself, then start a new session:
  > `claude plugin marketplace remove port` · `claude plugin marketplace add b-at-neu/port@<ref> --scope project` · `claude plugin install port@port --scope project`
- Skipped: `Not applying the pin here: <you're in a managed worktree, so run the commands below from the main checkout | this repository is the plugin's own source and your local dev loop is registered, and repointing it would replace that | the running copy isn't a cache install, so there's nothing to repoint>.`

Frontmatter `allowed-tools` grants exactly `Bash(claude plugin marketplace remove *)`, `Bash(claude plugin marketplace add *)` and `Bash(claude plugin install *)` — these narrow forms only, nothing broader.

## 10. Report, including what you did not do

Summarize: the config written, permissions added versus already present, labels created, recoloured, already current, and custom colour kept, whether the workflow was installed, and files touched.

**Report what step 3.5 found.** No `CLAUDE.md` at all → say every overridable category runs on the port default. Otherwise → list every `port-overrides` entry written this run with the port default it replaced, and every line refused with its reason.

Then state the manual steps explicitly. Chiefly:

> **The approval gate is advisory until you make it a required check.** Add `run-approval-check` as a required status check in a branch ruleset on `<integration>`. I have not done this: it is an administrative change, hard to reverse, and it can block every merge if misconfigured.

If `commands.artifacts` was installed, `audit-artifacts` may also be registered as a required status check now that it runs on every push rather than only at `<labels.approved>` — the same "I have not done this" framing applies: it is an administrative change the installer does not make.

Never let the operator walk away believing they have a merge gate they do not have. If `approvalGate` was left off, say that too — plainly, not as a footnote.

**If `commands.artifacts` was left null** — no Node, or the operator declined — say so here too: the stage agents will still produce the strict commit/pull-request/review/revision format, but nothing validates it locally, and a malformed one surfaces on the next push, or not at all if that workflow was never installed either.

**If `commands.worktrees` was left null** — say so here too: the pipeline creates a worktree per ticket regardless, and with no reclamation script installed they will accumulate under `.claude/worktrees/` with no automatic cleanup; `/port:worktree-clean` is manual-only without it.

**If `commands.budget` was left null** — say so here too: nothing measures or bounds ticket cost, and `reviewCycleCap` still bounds review loops only.

**If `commands.tracker` was left null** — say so here too: `/port:scope` refuses to create tickets until it's installed.

**In single-branch mode**, say instead of the warning below about the default branch differing from the integration branch (it is unreachable when there is only one branch, since single-branch mode sets `integration` to the default branch by construction): "Single-branch mode: `<default>` is both the integration branch and the default branch, so this config reaches dispatched agents on the merge that lands it. `/port:release` is unavailable. If you enabled the approval gate, it covers every pipeline pull request — there is no release pull request to exempt."

**If step 1 found this checkout is not on the integration branch**, say so here — this check is unconditional, including in single-branch mode: a checkout can be on a feature branch off the default branch even when there is only one long-lived branch, so this warning stays reachable regardless of branch model:

> ⚠️ You're on `<branch>`, not `<integration>`. Everything I just wrote — the config, the permission lists, and the plugin declaration — reaches dispatched agents only once it merges to `<integration>`, because their worktrees are checkouts of that branch and carry the committed files. Until then the cockpit works and dispatch does not.

**Plugin updates land on the next session, not mid-session.** Say that once. Under a tag pin, an immutable `ref` never advances on its own — the supported way to move to a newer release is **re-running `/port:init` and choosing Reconcile**, which re-resolves the newest published tag, reports the move in words, as above, and applies it to this machine through §9.5. Note also that `DISABLE_AUTOUPDATER` suppresses plugin updates entirely unless `FORCE_AUTOUPDATE_PLUGINS=1` is also set.

**The config just written must reach this repository's default branch — `<default branch>`, from step 0's `gh repo view --json defaultBranchRef` — before any dispatched agent can read it.** `impl-agent` and `revise-agent` bootstrap from `git show origin/HEAD:.claude/port.config.json`, which resolves the default branch, not `branches.integration`. If the default branch and the integration branch differ, say so here and be explicit (single-branch mode never reaches this, since the two are the same by construction): a config change merged only to `<integration>` does not reach dispatched agents until it also reaches `<default branch>`.

Also flag anything detection could not settle: no integration branch, no CI checks to mirror, an empty `commands.checks`. Finish with the next step:

> Start the cockpit with `/port:pipeline`, then say "work on #N" to opt a ticket in.
