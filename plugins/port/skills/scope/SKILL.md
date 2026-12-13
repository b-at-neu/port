---
name: scope
description: Stage 0 — interactive scoping of a major feature in five approved steps (reading, specifics, build proposal, mockups, sized breakdown), then an epic with dependency-ordered sub-issues, before any per-ticket planning. Runs on the session model; use a strong one. Usage: /port:scope <feature description>
argument-hint: "<feature description>"
allowed-tools: Read Write Grep Glob AskUserQuestion Bash(node *)
---

# Scope — Stage 0: epic decomposition

**Trigger:** manual — a human wants to break a major feature into tickets before planning.
**Input:** `$ARGUMENTS`, a feature description which may be rough.
**Model:** inherits the session. Use a strong one; this is the highest-leverage thinking in the pipeline, and every later stage amplifies it.

Small bug fixes and single-scope tickets do **not** need this stage — file an issue and opt it in through `/port:pipeline` directly.

**Requires `modules.scope`.** If `.claude/port.config.json` sets it false, say the repository has no decomposition flow configured and stop.

## Read the configuration first

Read `.claude/port.config.json` for `repo`, `tracker`, `docs.engineering`, and `docs.design` (for UI work). If it is missing, stop — this repository is not port-managed.

Then run the version gate, `node "${CLAUDE_PLUGIN_ROOT}/tools/config.mjs" check`, and follow `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` → "Config version" before the first step.

Tickets go to the repository's configured tracker, through `tools/tracker.mjs` only. Never call a vendor's CLI or API directly. The only `node` targets are `${CLAUDE_PLUGIN_ROOT}/tools/config.mjs`, `tracker.mjs`, `mockups.mjs` and `artifacts.mjs`.

## The approval gate

Every step ends with `AskUserQuestion` titled **"<Step> — approve and move on?"**, with the options **Approve** and **Change something**. Only **Approve** advances. Anything else revises the step, then asks again. Approving one step never approves a later one, and "just create them" before step 5 is answered with the step you are still on.

Read `docs.engineering` when it is set, plus the relevant parts of the codebase, so every step reflects how this repository is actually built rather than a generic shape.

## 1. Reading

Read the code the feature touches, then present:

- **Idea**, in your own words
- **Purpose** — the user or business problem it solves
- **Who is affected**
- **Existing behaviour it touches**, with files
- **Ambiguities**, or "None"

## 2. Specifics

Ask **one question at a time**, multiple choice where possible, starting from the ambiguities. Cover constraints, data-model and permission implications, and success criteria — how a human verifies the feature works. Close with a short list of what was settled.

## 3. Build proposal

State the call first, then let the human overrule it:

- **"Major scope — <why>. Here is how I would build it."** Major means it adds a component, a new data flow, or a real design choice.
- **"Not major — <why>. Skipping the build proposal; say so if you want one."**

When major, present **Components** (name and role), **Data flow**, and **Trade-offs** (the choice and why), then iterate to approval. The approved proposal goes into the epic body.

## 4. Mockups

State the call the same way: **"This changes what users see — drawing mockups."** or **"No UI change — skipping mockups."**

Pick a `<slug>`: the feature's kebab-case name, at most 40 characters. Write one HTML file per distinct screen or state with Write, at `.temp/mockups/<slug>/<nn>-<state>.html`:

- A full document with inline styles, and no script, remote font or remote image.
- **Draw the screen inside the app.** First read the screen's real layout shell, its components and the `docs.design` tokens (or the repository's own styles). Reproduce the surrounding chrome (navigation, header, page layout) at the capture size and change only what the feature changes. Never draw a lone component on a blank page.
- Define colours as custom properties on `:root`, with the dark values under `@media (prefers-color-scheme: dark)`. Every mockup is captured in both schemes.
- Nothing may scroll at the capture size unless the finished screen scrolls. Capture those screens in a separate call with `--scrolls`. Nothing may ever scroll sideways.

Name every path. If the session has a tool that renders HTML inline (an Artifact or visual-widget tool), show each mockup there too.

Capture the current set. Each file yields `<nn>-<state>.light.png` and `<nn>-<state>.dark.png`:

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/mockups.mjs" capture .temp/mockups/<slug>/01-<state>.html .temp/mockups/<slug>/02-<state>.html
```

Every `FAIL` line (overflow, or a dark capture identical to the light one) gets fixed and recaptured before you show anything. Then `Read` both PNGs of each mockup to check it rendered in both schemes.

On `NO-BROWSER` (exit 3), say **"No Chrome, Chromium or Edge was found, so I can't capture these myself. Open each HTML file in a browser, once in light and once in dark (DevTools > Rendering > Emulate CSS prefers-color-scheme), and save a screenshot to:"**, then list the `SAVE` paths. Wait, then `Read` each one. A missing PNG means asking again, never skipping it.

Iterate until approved. Each approved mockup keeps a label, which becomes its alt text.

## 5. Sized breakdown

Show the epic summary, then a table: `#`, title, two-to-three sentence scope, est. files, est. lines, UI, mockups (labels), blocked by. Sub-tickets are independently shippable, pull-request sized, and ordered by dependency.

Size each against the code it touches: aim for about 800 added or changed lines across about 30 files whose logic changes, with a cap of 1,000 lines or 40 files. Moves, import-only fixes, deletions and generated files don't count. Combine slices under about 300 lines with a neighbour, since every ticket also pays for its own plan and review.

A row over the cap carries **⚠ over cap**, with one line on why it can't split, or a proposed split.

Every UI row lists at least one approved mockup label. A UI row with none is not offered for approval: go back to step 4, or let the human reclassify the row as not UI.

**Create no issues before approval.**

## 6. Publish and create

Only after step 5's approval.

When there are mockups, write `.temp/mockups/<slug>/manifest.json` — a JSON array of `{ "file": "<repo-relative png>", "label": "<label>" }` entries, two per approved mockup: `<label>` for the light PNG, then `<label> (dark)` for the dark PNG — then publish:

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/artifacts.mjs" screenshots .temp/mockups/<slug>/manifest.json --key <slug> --out .temp/mockups/<slug>/published.md
```

`Read` the output. A `FAIL` stops everything before any `create`: report it and create nothing. On a Linear repository, say once that the images render only for viewers signed into GitHub with access to the repository, so they show as links elsewhere.

Write each body with the Write tool rather than passing it inline — bodies contain markdown and backticks, and inline quoting fails cross-platform:

- **Epic:** the summary; `## Build proposal` with the approved components, data flow and trade-offs verbatim (omitted when step 3 was skipped, with the skip stated in one line under the summary); `## Mockups` with every approved image from `published.md`; then the sub-ticket list in dependency order.
- **Each sub-ticket:** scope and acceptance; `## Mockups` for UI sub-tickets only, with the `**<label>**` and image blocks for its labels copied from `published.md`; last, `## Size`: `About <lines> added or changed lines across about <files> files.`, using exactly the numbers approved in step 5.

Create the parent epic, then each sub-ticket, keeping the key each call prints:

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/tracker.mjs" create --title "<Epic Title>" --body-file .temp/epic.md
node "${CLAUDE_PLUGIN_ROOT}/tools/tracker.mjs" create --title "<Sub-Ticket Title>" --body-file .temp/sub-<k>.md
```

Link each child to the epic:

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/tracker.mjs" link-child --parent <epic-key> --child <key>
```

Where order matters, add a blocked-by relation for every dependency, covering every transitive dependency rather than just one:

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/tracker.mjs" block --blocked <key> --by <key>
```

On any `FAIL` line, stop. Report the keys already created and the links already made, and never re-run `create` for a ticket that already printed a key.

**Leave every ticket unassigned and unlabelled.** Opt-in is what claims a ticket, and it assigns as well as labels. Until then the cockpit's unowned sweep is what keeps these visible — which is why they must carry no trigger label either.

## 7. Hand back

List the created ticket keys — epic and sub-tickets, in dependency order — and, when mockups were published, the mockup commit. Then remind the human:

> Nothing is opted in yet — in `/port:pipeline`, say "work on <key>" (the key `create` printed) to start a sub-ticket. The cockpit will warn if its blockers aren't merged.
