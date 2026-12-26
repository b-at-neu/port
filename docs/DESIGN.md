# Design Standards

Every stage agent working on interface work reads this document, because `docs.design` points at it: `plan-agent` designs UX states and copy against it, `impl-agent` builds to it, and `review-agent` cites it as a review dimension. It covers **`apps/desktop` only** — nothing else in this repository has an interface.

**Boundary with `ENGINEERING.md`.** `ENGINEERING.md` is how code is structured and what must be true of it. This document is what the interface looks like and the vocabulary for building it. **Accessibility requirements live in `ENGINEERING.md` §5 alone** and are not restated here; the contrast ratios each token pairing actually achieves are recorded in §1, as design vocabulary.

**Stack:** React · Tailwind · shadcn/ui (components added through its CLI, so their source is in the tree) · lucide icons · Inter and JetBrains Mono, bundled with the app so it works offline. Tokens are declared once, as CSS custom properties on shadcn's own role names, in the renderer's Tailwind theme stylesheet. That stylesheet is the only place a colour value appears.

**Identity.** The layout and spacing follow Claude Code's desktop app on purpose. The identity is port's own: navy accent, Inter, the sailboat mark (§8). The app must never look like an Anthropic product. No coral or cream palette, no Claude or Claude Code logo or wordmark, and never the name "Claude Code" for the app itself.

## 1. Tokens

### Colour roles

Components use roles, never values. Tailwind arbitrary colour values (`bg-[#…]`) and raw hex in components are not allowed. The one exception is `LabelChip` (§4), which shows a GitHub label's own colour.

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| `background` | `#ffffff` | `#1a1d23` | Main area |
| `sidebar` | `#fafafa` | `#121419` | Sidebar, group headers in lists |
| `card` / `popover` | `#ffffff` | `#23262e` | Raised surfaces: composer, menus, dialogs |
| `muted` | `#f4f4f5` | `#2b2f38` | Your messages in a conversation, inline code, idle pills, segmented-control selection |
| `accent` (hover/focus surface) | `#dfe5f2` | `#283453` | Hover and focused surfaces: sidebar rows, menu, command and select items, ghost/outline/secondary button hover, the active screen. Brand-tinted, so interactive surfaces read navy |
| `border` | `#e4e4e7` | `#393e4a` | Every divider and outline |
| `foreground` | `#18181b` | `#fafafa` | Primary text |
| `foreground-secondary` | `#3f3f46` | `#d4d4d8` | Sidebar items, secondary labels |
| `muted-foreground` | `#71717a` | `#a1a1aa` | Metadata, ticket numbers, section labels, timestamps |
| `faint` | `#a1a1aa` | `#71717a` | **Non-text only**: idle dots, disabled glyphs, decorative strokes, scroll bar thumbs |
| `segment-past` | `#a1a1aa` | `#d4d4d8` | Finished `PhaseBar` segments and `PhaseList` dots |
| `segment-future` | `#e4e4e7` | `#2b2f38` | Not-yet-reached `PhaseBar` segments and `PhaseList` dots |
| `primary` | `#172554` | `#2f4a8a` | Primary button fill and the send button. The dark fill is a lighter navy with white text |
| `primary-foreground` | `#ffffff` | `#ffffff` | Text and icons on `primary` |
| `primary-text` | `#172554` | `#a5b8e3` | Links, row actions, `ContextMeter` fill |
| `ring` | `#172554` | `#a5b8e3` | Focus ring, selection outline |
| `selection` | `#f4f6fb` | `#1d2640` | The selected row in a list |
| `brand` | `#172554` | `#172554`, with a 1px `#52669a` border | The mark's tile (§8), never anything else |
| `brand-foreground` | `#ffffff` | `#ffffff` | The mark's own strokes inside its `brand` tile (§8) — never inverts, since the tile's background does not either |
| `overlay` | `rgb(0 0 0 / 50%)` | `rgb(0 0 0 / 50%)` | The Dialog/AlertDialog/CommandDialog scrim — dims what is behind it rather than reading as a surface of its own |
| `syntax-keyword` | `#cf222e` | `#ff7b72` | Highlighted code: keywords, built-ins, selectors |
| `syntax-string` | `#0a3069` | `#a5d6ff` | Highlighted code: strings, regexes, attributes |
| `syntax-comment` | `#57606a` | `#9aa3ad` | Highlighted code: comments |
| `syntax-constant` | `#0550ae` | `#79c0ff` | Highlighted code: numbers, literals |
| `syntax-function` | `#8250df` | `#d2a8ff` | Highlighted code: function/type names |

**Navy is the brand; blue is a status.** Navy marks what you can act on and port's own identity. Blue appears only as the `working` status below. The two never stand in for each other. `accent`, `selection` and `primary` are the brand in both themes, and anything not interactive (`segment-future` PhaseBar segments, meter tracks, tags) uses `border` or `muted`, never `accent`.

### Status roles

Status colour is separate from the accent and means the same thing on every screen.

| Status | Means | Pill background / text (light) | Pill background / text (dark) | Dot (light / dark) |
| --- | --- | --- | --- | --- |
| `working` | Claude is doing something | `#dbeafe` / `#1d4ed8` | `#0f2a5c` / `#93c5fd` | `#2563eb` / `#3b82f6` |
| `attention` | Caution: draining, stale data, a warning | `#fef3c7` / `#92400e` | `#3b2506` / `#fcd34d` | `#d97706` / `#f59e0b` |
| `success` | Done, passing, running pipeline | `#dcfce7` / `#166534` | `#052e16` / `#86efac` | `#16a34a` / `#22c55e` |
| `danger` | Failed, conflict, red check | `#fee2e2` / `#991b1b` | `#3b0d0d` / `#fca5a5` | `#dc2626` / `#ef4444` |
| `idle` | Paused, queued, nothing happening | `muted` / `foreground-secondary` | `muted` / `foreground-secondary` | `faint` |

**Red always means "needs you".** It is never decoration, and nothing that needs you is shown in any other colour. Amber is caution only and never pulses.

### Phase palette

Where a status colour says what is happening, a phase colour says which pipeline phase an item is in. One palette per phase is used on GitHub's labels, the Board's pills and `PhaseBar`, and the sidebar's session dots. Components use the `--phase-<palette>-*` roles, never a status role, for anything phase-shaped.

| Phase | Palette | Label keys | Pill fill / text (light) | Pill fill / text (dark) | Dot (light / dark) |
| --- | --- | --- | --- | --- | --- |
| Plan | `plan` | `planning` | `#9333ea` / `#ffffff` | `#9333ea` / `#ffffff` | `#9333ea` / `#a855f7` |
| Implement | `implement` | `implementing` | `#2563eb` / `#ffffff` | `#2563eb` / `#ffffff` | `#2563eb` / `#3b82f6` |
| Review | `review` | `reviewing` | `#facc15` / `#422006` | `#facc15` / `#422006` | `#a68500` / `#facc15` |
| Revise | `revise` | `revising` | `#d61f8a` / `#ffffff` | `#d61f8a` / `#ffffff` | `#d61f8a` / `#ec4899` |
| Refresh | `refresh` | — | `#f4f4f5` / `#3f3f46` | `#2b2f38` / `#d4d4d8` | `#71717a` / `#a1a1aa` |
| Needs you | `needs-you` | `needsYou` | `#dc2626` / `#ffffff` | `#dc2626` / `#ffffff` | `#dc2626` / `#ef4444` |
| Done | `done` | `approved` | `#22c55e` / `#052e16` | `#22c55e` / `#052e16` | `#16a34a` / `#22c55e` |
| Flow | `flow` | — | `#0f766e` / `#ffffff` | `#0f766e` / `#ffffff` | `#0d9488` / `#14b8a6` |

- **Queued is a ring, in flight is filled.** A queued trigger label draws its dot as a 1px ring and an in-flight one as a filled dot. The same split holds on GitHub: a trigger is a lighter shade than its in-flight label.
- **GitHub's label is the light dot.** Each palette's one label uses exactly its light-theme dot colour. `refresh` is an app-only phase, so on GitHub a refresh shows as Revising. The `port` marker stays neutral off the palette, in the app's navy accent.
- **Waiting on you pulses.** A gate that needs the operator (plan review and ready to merge) pulses in its own phase colour. In the sidebar, a running pipeline session's dot pulses in its phase colour.
- **`needs-you` overrides.** A gate label, a stalled or interrupted item, and a live stage session waiting on a permission prompt, a question or a `BLOCKED:` hand-back show the `needs-you` palette and pulse, whatever phase they are in. Once the operator answers, the dot goes back to its phase colour.
- **Blocked is held, not waiting.** A `blocked` ticket keeps the `needs-you` palette but does not pulse on the Board, because it is held, not waiting on the operator. Only the sidebar dot of a live session with a `BLOCKED:` hand-back still pulses, since that marks the session, not the ticket's place in a queue.
- **Pills are solid.** A phase pill is a saturated fill with white or near-black text, the same in both themes; the dot inside it takes the text colour. Tinted pills are for status (`StatusPill`), not phases.
- **Hues stay apart.** Plan purple, implement blue, review yellow, revise pink, needs-you red, done green, flow teal: every phase sits ≥30° from every other, so nothing but `needs-you` reads as red and nothing but `done` as green. `phase-palette` checks this on the light pill and dot of each coloured palette.
- **Review's light dot is the pill's yellow, darkened** (`#a68500`). Bright yellow measures under 2:1 on white, and a yellow dark enough for 3:1 can only be a deep gold, so the light-theme dot is deliberately darker than its pill. It keeps the pill's hue exactly, so it reads as the same yellow in shadow rather than a different colour. The dark theme's dot is the pill's own `#facc15`.
- **Aliases.** Only the *dots* of `implement`, `needs-you` and `done` reuse `working`, `danger` and `success`. Their pills are their own. `refresh` reuses `idle` except for its dot, because `faint` fails 3:1.

**Diffs:** added lines `#f0fdf4` / `#166534` (dark `#06240f` / `#86efac`); removed lines `#fef2f2` / `#991b1b` (dark `#2a0b0b` / `#fca5a5`).

### Measured contrast

WCAG ratios for the pairings the interface uses. The requirement itself is in `ENGINEERING.md` §5.

| Pairing | Light | Dark |
| --- | --- | --- |
| `foreground` on `background` | 17.7 | 16.2 |
| `foreground-secondary` on `background` | 10.4 | 11.4 |
| `foreground-secondary` on `accent` | 8.3 | 8.3 |
| `muted-foreground` on `background` / `sidebar` | 4.8 / 4.6 | 6.6 / 7.2 |
| `muted-foreground` on `muted` / `accent` | **4.4 / 3.8: fails** | 5.2 / 4.8 |
| `faint` on `background` | **2.6: fails** | **3.5: fails** |
| `primary-foreground` on `primary` | 14.7 | 8.5 |
| `primary-text` on `background` / `sidebar` | 14.7 / 14.0 | 8.5 / 9.3 |
| `primary-text` on `selection` | 13.6 | 7.5 |
| `primary-text` on `accent` | 11.6 | 6.2 |
| `working` pill text on its background | 5.5 | 7.7 |
| Status pill text on its background | 6.4 – 6.8 | 8.9 – 10.6 |
| Phase pills and dots | Phase pill text ≥ 4.5 on its fill; dot ≥ 3.0 on `background`, `sidebar` and `selection`, both themes, enforced by `scripts/checks/phase-palette.ts` | |
| Diff text on its background | 6.8 / 7.6 | 11.8 / 9.6 |
| `diff-added-foreground` / `diff-removed-foreground` on `background` | ≈7.1 / ≈8.3 (estimated by hand, not measured) | ≈12.0 / ≈8.9 (estimated by hand, not measured) |
| `syntax-keyword` on `muted` | 5.3 | 5.3 |
| `syntax-string` on `muted` | 12.9 | 8.7 |
| `syntax-comment` on `muted` | 4.6 | 5.2 |
| `syntax-constant` on `muted` | 6.1 | 6.9 |
| `syntax-function` on `muted` | 5.9 | 6.9 |

Two rules follow from the failures:
- **Text on `muted` or `accent` surfaces uses `foreground` or `foreground-secondary`,** never `muted-foreground`.
- **`faint` is never used for text.**

The dark `brand` tile's `#52669a` border measures 3.3 against `sidebar`, enough to keep the mark from disappearing.

Dark surface lightness (CIE L*): sidebar 6.3 · background 10.7 · card 15.2 · muted 19.4 · accent 22.1. Each step is at least 4, enforced by the same check.

### Spacing, size and shape

| Token | Value | Used for |
| --- | --- | --- |
| Grid | 4px | Every margin, padding and gap is a multiple of 4 (2px allowed only inside pills and the phase bar) |
| Panel padding | 16px | Every screen body, through the shared `Screen` layout (§4). The main area itself has no outer padding: headers and lists run edge to edge, and list rows carry their own 16px inset |
| Screen header height | 44px | The bar at the top of each screen |
| List row height | 36px | Board, Backlog, Needs you |
| Group header height | 32px | "Plan", "Implement", … |
| Sidebar row height | 28px | Sidebar |
| Sidebar width | 248px, collapsible | — |
| Detail pane width | 400px default, resizable 320–640px | Right-hand pane. One width shared by every screen and restored on launch. It leaves the page 360px, or the kanban's column minimum on the Board |
| Conversation column | max 680px, centred | Session view |
| Control height | 26px small, 32px default | Buttons, inputs |
| Radius | 6px controls · 8px cards, popovers, dialogs, diffs · 10px the composer · full for pills | — |
| Elevation | Borders separate surfaces. Shadows only on popovers, menus and dialogs | — |

## 2. Typography

| Use | Family | Size | Weight |
| --- | --- | --- | --- |
| Body, list rows | Inter | 14px / line height 1.5 (conversation text 1.6) | 400 |
| Secondary text, buttons, tags | Inter | 13px | 400 / 500 |
| Metadata, section labels, pills | Inter | 12px | 500 |
| Panel and screen titles | Inter | 16px | 600 |
| Code, paths, commands, diffs, branch names | JetBrains Mono | 13px | 400 |

- Only weights 400, 500 and 600.
- Nothing below 12px.
- Counts, costs, durations and ticket numbers use tabular figures (`font-variant-numeric: tabular-nums`).
- Section labels are sentence case at 12px/500, not uppercase.
- Sidebar: screen, repo and session rows at 14px; the footer at 13px.

## 3. Layout

**Window:** native title bar on every platform. Three columns: the sidebar, the main area, and an optional detail pane. The app restores the last screen, selection and collapsed state on launch; with no saved screen it opens the first ready repository's Board.

**Older-model banner:** when a session showed that Claude Code resolves a model nickname to an older model than the newest port knows, an amber `ErrorBanner` sits above every page, naming the models and `claude update`, with **Open Connections**. It never blocks, cannot be dismissed, and clears once a session reports the current model or the installed CLI version changes.

**Sidebar, top to bottom:**
1. **Mark, wordmark and the app version** in muted small text, then **New session**, **History** and **Hide sidebar** as icon buttons on the right.
2. **Repo groups:** one collapsible group per registered repo (`RepoGroup`, §4). The header has:
   - a caret that collapses the group, with the state remembered;
   - the repo name (without the owner; `owner/repo` in the tooltip);
   - a red count of what waits on you, shown only above 0, so a collapsed group still signals;
   - its run-state `StatusPill` menu (§4). A repository that is not ready shows a pill instead: **Not ready** (grey) for a missing folder or one never adopted, **Config error** (red) for a broken config, each linking to the repository's adopt page or Settings → Repositories entry. A ready Linear repository with no API key shows **Needs key** (amber) in place of the menu.

   Expanded, the group holds four screen rows, **Board**, **Needs you** (with the same count), **Backlog** and **Releases**, each opening that screen scoped to the repo with `?repo=`. The row for the open screen is drawn in `accent`. Directly under Releases, at the same indent as the screen rows, come the repo's live stage sessions, labelled `#N <title>`, then your own live sessions in it (a flow session, such as scope or analyze, has a teal `flow` dot that pulses while it runs); a repo with no sessions shows nothing below Releases. Each stage row has a `PhaseDot` in its phase colour, so the colour alone says which phase it is in; it pulses while the session runs. A session that waits on you keeps its row, with a red pulsing `needs-you` dot; a session leaves the list only once it closes or ends. The row for the session on screen is drawn in `selection`. If the group is collapsed, its header is drawn in `selection` instead, whether it holds the open screen or the open session.
3. **Other sessions:** your live sessions in no registered repo, tagged with their folder. Hidden when empty.
4. **Update notice:** a bordered card with the new version, a **Release notes** link and an **Update** button. It appears only when a newer release is available, and the collapsed rail shows an icon instead. On macOS and Linux `.deb`, clicking **Update** downloads the installer, with a progress bar, then opens it; a failed download offers **Try again** and the release page. On Windows and Linux AppImage, **Update** downloads the update in place and restarts port to install it, asking first when stage sessions are running; if that fails it falls back to the installer download.
5. **5-hour usage row** (`SidebarUsage`, §4): shown in the expanded sidebar only when a plan-usage reading is available. Hidden entirely (no strip, label, border or refresh button) with no live session, an API-key session, or a failed probe. Row one: `5-hour usage` label, the refresh icon button, and the reset time on the right (omitted when the SDK gave none). Row two: a full-width track filled `primary` below the warning threshold, `attention` from the warning threshold, `danger` from the critical threshold and when reached; the percentage sits directly after the track in `tabular-nums`. When reached (100% or a five-hour rejection), a red "Limit reached" line (`text-danger-pill-foreground`) sits between the two rows and the percentage reads `100%`; the reset time stays on row one. When the SDK answers available but gives no usable five-hour figure, 0% is shown with an empty track. The collapsed rail does not show this row.
6. **Footer:** a Settings button across the full footer width, plus one status dot for the `claude` CLI, `gh` and every integration's reads. It is amber when a read is late (more than 2× its interval) or rate-limited, or Claude Code runs an older model (its line reads **older model**), red when a read is failing, more than 5× late, or the CLI is missing or signed out, and grey when anything is unread or unchecked. The dot opens a popover on hover, focus and click: one line per connection with its state and age, a line per repository read, a line per local source, and a link to Settings → Connections. Leaving closes it after 150ms, and Esc closes it.

**Collapsed rail (48px):** the expand button, then icons for the selected repo only, Board, Needs you (with a red dot when that repo has something waiting), Backlog and Releases, then the update button and Settings. The selected repo is the one on screen, else the one whose session is open, else the last one used, else the first. There are no per-repo icons.

**Screens in the first release:**

| Screen | Content |
| --- | --- |
| Needs you | Everything waiting on the operator, newest first, each with its action inline: plan reviews, PRs ready to merge, questions from stage sessions, permission requests from your own sessions, escalations, blocked tickets with the decision they wait on. An edit approval reads "#N wants to edit <path>", with the agent's reason as a second muted line, the `+N −N` counts and Review. A pinned **Stuck** group appears first when present, with two row kinds: a **stuck ticket** (a reason-less escalation — `#N <title> has no way forward`, note `Imported from its needs you label, so port has no reason on record.`, action **Unblock**) and a **stuck repo** (`<repo> is paused, so N queued tickets are not moving`, a cause note, action **Run**). A row leaves the group as soon as its ticket is unblocked or its repo is running. |
| Board | Grouped list or a read-only kanban (List/Board toggle, `?view=`, remembered), both by phase: Plan, Implement, Review, Revise, Ready to merge. The list shows one bar per phase that has rows. A ticket keeps its phase from claim to merge, and its state (queued, waiting on you, blocked) shows on the row's dot and pill or the card |
| Backlog | Open tickets not yet in a pipeline, with **Work on**: interactive plan review or auto-plan. Epics have no **Work on**; their sub-tickets do. Child epics nest inside their parent, indented, and wave numbers run on through them. The ticket count and label filter sit in the header |
| Releases | The repository's upcoming release (the PRs merged since the last release) with the one action its phase allows (**Cut release**, **Open PR**, **Publish**), then every previous release, whose notes open in the detail pane. Its current version sits in the header |
| Session | Conversation and composer, with a slim header (title, repo, one status pill, a "…" menu with **Rename**, and **Close session**) and an always-open right-hand pane with **Activity**, **Files** and **Checks** tabs, chosen by `?pane=`. **Activity** shows what Claude is doing now, its todo list, running subagents and background tasks, and recent work; its count is todos done over total. **Files** lists the changed files with their counts, and a diff opens in place. **Checks** shows the latest run of each of the repository's configured checks. Below `lg` the pane collapses to a 44px icon rail, and a click opens that tab over the page |
| History | Past sessions and transcripts, with search |
| Settings | Full width, with five tabs chosen by `?section=`. General, Connections, Usage & storage and Repositories read as one narrow column of titled sections of rows; Logs runs edge to edge. **General** (theme, notifications, Sessions with the session limit and new-session defaults, Usage Data, and Updates with the version and update status). **Repositories** (one collapsible entry per repository, headed by its name and a status pill: Config error, Held, or its run state. Each entry opens on a read-only bar with **Open config file** and **Update config** (the existing upgrade pull request, disabled with a tooltip reason when there is nothing to update), then its banners (a stop in the `danger` tone, warnings in `attention`), then sections of rows: Tracker (with Switch to Linear…, which holds the Linear team and setup check, and Add key…), Branches, Models, Gates & Limits, Commands & Docs, Labels, Upgrade, Maintenance (logs, folder, Remove repository, which confirms), and CLAUDE.md Overrides for overrides no row shows. A repository that was never adopted has no entry body: its sidebar row reads Not ready and opens the adopt page; a broken config reads Config error and a ready Linear repository with no key reads Needs key, both opening its entry). **Connections** (a banner while setup is unfinished, the Set Up port checklist, Claude Code with its CLI version (under the older-model warning, with **Recheck**, when it applies), sign-in, local sessions and worktrees, and GitHub with `gh`, the shared rate limit and each repository's last read). **Usage & storage** (spend by repository and period, disk use). **Logs**, with a full-width segmented control chosen by `?log=`: Audit log, Incidents, Denials and Worktrees are data tables with a detail pane. The audit log (every write port made to GitHub, newest first) is filterable by repo, ticket and result. Incidents (every anomaly port recorded, grouped by signature) carry a plain-English meaning per bucket, show a group's records in the pane, are filterable by repo and export as one JSON file. Denials (every tool call a stage session's policy denied, grouped by rule, command or actor, filterable by repo, sortable by count or last seen, with the group's detail in the pane). Worktrees (every worktree port created, across repositories, with its ticket, ticket status and live session; the pane removes one, and a finished ticket's leftover links to Incidents). The old `/repositories`, `/audit` and `/about` routes, the old `pipeline`, `about`, `audit`, `incidents` and `denials` sections, and a repository page's `tab=worktrees` and `tab=denials`, redirect here |

Scoping epics and analytics are out of scope for the first release.

**Detail pane rule.** Selecting an item in a list (a ticket, worktree, denial or release) opens it in the right-hand pane instead of navigating away. Esc closes it. Clicking the selected row again, or empty space on the page, deselects it and closes the pane; clicks on a control, inside the pane, or in a menu or dialog do not. Its left edge is a resize handle: drag it, or focus it and use ← / → (Shift for larger steps), Home / End; double-click resets it. Full-page navigation is only for screens and sessions. On the Backlog, J / K move the selection without opening the pane, since each open reads GitHub; a click or Space opens it.

**Board row anatomy, left to right:**
- ticket number (`muted-foreground`, tabular);
- title (truncates);
- repo tag;
- `PhaseBar`;
- phase pill;
- beside text, on a tick-held item only: a short muted detail (`"Someone else's"`, `"Behind #N"`, etc.) with the full reason and its unblocking action in the tooltip; absent when the reason carries no beside text (`conflicting`, `integration-green`);
- blocked-on tag, on a blocked ticket only: the open dependency it waits on, else the agent's or the ticket's reason, else "Reason on ticket". On a card the reason wraps to at most three lines with inline code rendered; in a row it stays one truncated line;
- stacked-on tag on a stacked ticket only: `Stacked on #N`, linking to it; an approved stacked PR's phase pill reads `Merge #N first` instead of Ready to merge;
- the one next action as a link ("Review plan", "Open PR", "Refresh").

**Board card anatomy, top to bottom** (kanban view):
- ticket number (`muted-foreground`, mono, tabular), the muted `(PR#537)` suffix, a "No ticket" tag on an unlinked PR, then on the right 16px icons with tooltips for Auto-plan and Dispatched. The kanban never shows a repo tag, because the screen shows one repository;
- title, clamped to two lines;
- phase pill (overridden to **Waiting** / **Refreshing** / **Needs you** for tick-held items per the category table), beside text for tick-held items (muted, with the full reason in the tooltip), blocked-on tag on a blocked ticket only, stacked-on tag on a stacked ticket only (`Stacked on #N`, linking to it; an approved stacked PR's phase pill reads `Merge #N first` instead of Ready to merge), an "Operator joined" tag after it when the operator has joined, then the one next action as a link;
- a 4px left edge in the card's own phase dot colour (`needs-you` red for a card that waits on you). Each column header is a `PhaseDot`, the name and its inline count at 12px/500, over a 2px rule in the column's dot colour: plan, implement, review, revise, then `done` for Ready to merge. The five columns share the page width equally with a 9rem minimum, and the board scrolls sideways only below that. The pinned header row scrolls with them. Column bodies stay on `background`.

**Board pane anatomy, top to bottom** (the detail pane for a ticket):
- header: title, key, repo and phase pill;
- actions row: Hold or Resume, Override stage (a menu of the stages it can move to), Refresh on a PR waiting at review, revise or merge, and at most one decision button. Hold confirms only while a session is live; Override always confirms and names the session it ends;
- `PhaseList`: the phase dots with who and when;
- `SessionList`: every session the ticket ran, oldest first;
- "History of writes";
- hold footer, only when the ticket is held or waiting: a `border-t` block with a labelled group per reason, in this order: **Blocked on** (the dependencies, the agent's answer box, the ticket's reason), **Waiting on you** (the gate, leading with the action), **Held** (the operator's own record pause — "Held by you. Resume queues it again."), **Waiting** (each tick hold, one line each), **Pipeline** (unchecked, cycle, stalled and observation notes). It never uses a `muted` surface.

**Conversation:** document flow, not chat bubbles.
- **Prompt card:** a stage session's first message, and the first message of a flow that shows its prompt, is a `PromptCard`: a `muted` block with an eyebrow, a title, and the instructions folded into a `Collapsible`. It is never editable.
- **Your messages:** `muted` blocks. Hovering or focusing one shows Edit, which opens an inline editor that sends the edited prompt as a new session forked from just before it; the original session stays as it is. Not offered on stage sessions, earlier-conversation history, subagent prompts or truncated prompts.
- **Claude's text:** full width, rendered markdown.
- **Tool calls:** a one-line `ToolCallRow` (icon, verb, mono path or command, result summary) that expands.
  - Consecutive finished calls of one kind (reads, searches, commands, web lookups, or one identically named other tool) that start within 30s of each other fold into one expandable `ToolGroupRow`. Different kind, a gap over 30s, or Claude's text closes the group. Thinking between two members rides along inside it.
  - Never grouped: edits, a failed or non-zero Bash, a running call, TodoWrite and subagents.
  - Every edit is its own row with a green `+N` and red `-M` line count. Only the newest edit shows its diff open.
  - The call in flight is one highlighted row that updates in place when its result arrives.
- **Composer:** only attach, the input and its action buttons. The input starts one line tall, grows with its text up to 240px, then scrolls; it shrinks back as text is removed. One line is no taller than the attach, Send and Stop buttons, which stay bottom-aligned as the input grows. The needs-you card is the conversation's last item and scrolls with it; queued chips sit above the composer. The `/` menu lists every command the session reports (blocked ones are absent), with a plugin problem as a non-selectable first row.
  - Idle shows Send. While Claude works with an empty input, Send becomes Stop; with text typed it reads Queue, with Stop beside it. Stop shows a spinner and "Stopping…" until the turn ends.
- **Controls box:** a separate `card` at the bottom of the pane, outside the tabs, with no heading.
  - Model, Mode and Effort selects with 12px captions. On a stage session they are disabled and hovering shows "Set by the pipeline for this stage".
  - `ContextMeter`, then Cost and Time in two columns.

**Keyboard:**

| Keys | Action |
| --- | --- |
| Ctrl/Cmd+K | Command palette |
| Ctrl/Cmd+N | New session |
| Ctrl/Cmd+1…9 | Jump to session |
| Ctrl/Cmd+Tab | Next session |
| Ctrl/Cmd+B | Toggle sidebar |
| Ctrl/Cmd+Enter | The waiting card's or open dialog's primary action; not on permission prompts or destructive confirms |
| F2 | Rename your own session; stage sessions cannot be renamed |
| Enter / Shift+Enter | Send / new line in the composer |
| Shift+Tab | Cycle the permission mode in the composer; does nothing on a stage session |
| ↑ / ↓ | Previous / next sent prompt when the composer is empty |
| ← / → in the mockup viewer | Previous / next mockup |
| Esc | Close suggestions, else stop Claude's turn when the composer is focused (the Stop button does the same); otherwise close the pane overlay (the session page's icon rail, returning focus to its icon) or the dialog. In a queued message's edit field it discards the edit and never stops the turn |
| J / K, then Enter | Move through Board and Backlog rows, open the selected one |
| Space | Open the selected Backlog row in the detail pane |
| ← / → on the pane edge | Resize the detail pane |

## 4. Component treatments

**shadcn primitives.** Use them as shipped and change them only through variants:
- Button: `default` (primary), `secondary`, `outline`, `ghost`, `destructive`; sizes small and default. Every primary button in a needs-you card or a dialog carries a trailing `Ctrl ↵` chip (`⌘ ↵` on macOS) in its own text colour at 70% opacity, with no border, and Ctrl/Cmd+Enter inside the card or dialog clicks it. Exempt: destructive confirms (a chord must never reach an irreversible action) and `PermissionCard` (its Allow is disarmed on purpose). In a card with a feedback box, the Keep editing button becomes primary once the feedback has text and the approve button turns `outline`; the buttons keep their positions.
- DropdownMenu, ContextMenu, Command, Dialog, AlertDialog, Popover (the sidebar's status dot), Tooltip.
- Tabs, Input, Textarea, Select, Checkbox, ScrollArea, Separator, Skeleton, Collapsible, Sonner toasts.
- Switch, only on the Settings screen. Its off track is `border`, so it reads against the page.

**port components.** These live in one shared components folder; a screen never builds its own version.

| Component | Treatment |
| --- | --- |
| `Screen`, `ScreenBody` | The layout every screen is built from: a 44px `ScreenHeader`, then one body variant: `list` (edge to edge, rows inset themselves), `page` (16px padding), `form` (16px padding, 512px column), `conversation` (16px padding, centred 680px column). A screen never sets its own outer padding |
| `StatusPill` | Dot, then label, using the status roles. With a menu it shows a chevron: the repo run state is `● Running ▾` with Run, Drain and Stop, each with a one-line hint (Drain "finish in-flight", Stop "stop now") |
| `LabelChip` | A GitHub label as a full-radius pill: 11px/500, 1px `border` outline, max 8rem and truncating. Its fill is the label's own GitHub colour, which is repository data and not a design token, so this is the one place a hex reaches a component, applied through `style` from `renderer/lib/label-color.ts`. Text is black or white, whichever contrasts more with the fill. A missing or malformed colour falls back to `muted` with `foreground-secondary` text |
| `PhasePill`, `PhaseDot` | A `StatusPill`'s anatomy as a solid fill from the phase palette (§1); its dot is drawn in the pill's text colour. `PhaseDot` is a ring while the stage is queued and filled while it is in flight, and pulses while the stage waits on you, or, for a running pipeline session in the sidebar, in its phase colour. The `needs-you` palette overrides the phase colour for anything that needs the operator |
| `PhaseBar` | Five 10×4px segments with a 2px gap, for plan (including plan review), implement, review, revision, merge. Finished segments use `segment-past`, the current one the current stage's full phase dot colour, or `needs-you` when it waits on you, not-yet-reached ones `segment-future`; a merged item is every segment `done`. Tooltip names the phase |
| `PhaseList` | Vertical version for the detail pane: an 8px dot per phase in the same colours as `PhaseBar`, with who and when ("Plan approved by you · 2h ago") and live cost and time on the current phase. It lists no sessions |
| `SessionList` | The detail pane's sessions: a heading, a summary strip (run time, session count, cost; an unknown value is omitted), then one row per session in start order. Each row is a `PhasePill` type chip (Plan, Implement, Review, Revise, Your session) in the phase colour the session ran in, a `Live` badge (`working` status) while it runs, then its duration (`so far` while live), when it was last active and its cost. A "Your session" that no phase claims takes the `refresh` (idle) palette. The name is always text, never colour alone |
| `TicketRow`, `RepoGroup`, `SessionRow`, `NeedsYouItem` | The list rows (§3) |
| `TicketCard` | The Board kanban's card (§3): `card` surface, 1px `border`, 8px radius, 8px padding, a 4px left edge in its own phase dot. Hover is `accent`, selected is the list row's `selection` and `ring`. A kanban column header is a `PhaseDot` plus a 2px rule in the same dot colour |
| `MeterBar` | A `border` track holding one or more flat segments, clipped by the track's full radius, in two sizes: compact 56×4px and full-width 6px. `ContextMeter` fills the full one with `primary-text`. The Backlog epic bar fills done with `success`, then in progress with the `review` phase dot (the palette's only yellow; `attention` is caution-only), with the counts in text, aria label and tooltip |
| `ToolGroupRow` | Two or more grouped tool calls (§3 Conversation). A 28px row with a chevron, the kind's icon, a `foreground-secondary` title ("Read 4 files", "Ran 3 searches") and a truncating mono list of the first two member labels plus "+N". Reads use the shortest trailing path unique within the group. No right-side summary. Expanded, the members indent under a `border-l` rule. Opens by default only when it holds the search-focused entry |
| `ToolCallRow`, `DiffView`, `Markdown`, `CodeBlock`, `Composer`, `ContextMeter`, `UsageMeter`, `ControlsBox` | Session pieces. `CodeBlock` wraps long lines; only `DiffView` scrolls sideways. `Composer` has Send, Queue and Stop buttons; Stop is an `outline` button with a `Square` icon, never disabled by a locked input. `ContextMeter` is a `Context` label row with `61% · 122k of 200k` on the right, over a full-width 6px bar; with no reading the right side is `—`. `UsageMeter` renders two rows and accepts a `refresh` slot: row one is the limit's label (`5-hour usage`) plus the refresh slot on the left, and the reset time (`resets 4:30 PM`) on the right when available; row two (present only with a plan-usage bar) is the full-width track in a `flex-1 min-w-0` wrapper followed by the percentage (`tabular-nums text-foreground-secondary`) in `text-meta`. The bar is filled `primary` below the warning threshold, `attention` from warning, `danger` from the server's critical threshold and when reached. When reached (`status === 'rejected'`), a `text-meta text-danger-pill-foreground` "Limit reached" line sits between row one and row two, and the percentage reads `100%`. No pills. Other windows, and any failed or unavailable plan reading, keep `bar: null` (no track, no percentage). `ControlsBox` is a `card` with a 1px `border`, 8px radius, 12px padding and gap, pinned under the pane's tabs and at the bottom of the rail overlay; it holds the Model, Mode and Effort selects and `ContextMeter` and Cost and Time. `ToolCallRow` carries a per-tool one-line summary and default-open rule (the newest edit, TodoWrite, a running subagent, a failed Bash); a row follows its default until the user toggles it. An edit's summary is `+N` in `diff-added-foreground` and `-M` in `diff-removed-foreground` with tabular figures and an `aria-label` ("N lines added, M removed"), preceded by a `New file` tag for a created file. The running call takes a `bg-working-pill` fill with an 8px radius, `foreground` text and a `working-pill-foreground` "Running" summary, with `aria-current="step"`; it never pulses. Its body delegates to `ToolCallDetail`'s Bash/TodoWrite/Task/lookup views. A subagent's children nest recursively under its row, indented with a `border-l` rule; an orphaned child (its parent row evicted from the window) carries the label "Subagent · parent call not shown" |
| `SidebarUsage` | The sidebar's conditional 5-hour usage row (§3 item 5): renders `null` with no plan-usage reading (no live session, API-key session, or failed probe) — no strip, border or refresh button. With a reading, a `px-3 py-2 border-t border-border` strip sitting above the footer's `Separator` renders `<UsageMeter>` with an owned refresh `IconButton`. The refresh button invalidates `session.planUsage` and `session.list`; it spins and is disabled while either refetches. Polls `session.planUsage` every 60 s. |
| `PermissionCard` | The session page's oldest pending prompt, above the composer, in the same `rounded-[10px]` `border` card as the question and plan cards. A `needs-you` dot and the heading ("Edit a protected file" with the path in mono for a protected path), then the primary line in a mono block, with file paths relative to the session's worktree root. An Edit, MultiEdit or Write request shows a red/green line diff (`DiffView`, no hunk headers) and an "Add a reason for denying" toggle; any other tool has a "Show full input" toggle that opens the full input and the optional deny reason. Then Deny · Allow once · Allow for this session with the grant line under it. A stage session's protected edit shows a "Why:" line with the agent's reason under the path. Allow is disarmed for 600 ms. It is not modal: no autofocus and no Esc-to-deny |
| `ProposalCard` | A scope session's `propose_tickets` call, in the needs-you slot above the composer, in the same `rounded-[10px]` `border` card as the plan card. A `needs-you` dot, the heading "Tickets to create", the agent's one-line why, a **New tickets** list (ref, title, an `Epic` tag, summary, the estimate line ("N files · N lines") with an attention `StatusPill` "Over the size cap" and tooltip when it passes 1,000 lines or 40 files, "Blocked by: …", and a **Show body** disclosure that opens the markdown), an **Existing tickets** list when non-empty, a feedback textarea, then Make it an epic / Make it one ticket · Create tickets (primary), which becomes Revise (primary) once the feedback has text. |
| `PlanReviewCard` | A plan stage session's `present_plan` call, in the needs-you slot, in the same card as `ProposalCard`. A `needs-you` dot, the heading "Review the plan", the plan as markdown in a scrolling `bg-muted` box, a feedback textarea, then Request changes (disabled until there is feedback, and primary once it has) · Approve plan (primary until then). A plan that ran on `models.planLight` adds an outline "Replan with <model>" before them, never primary; it opens a confirm dialog, offered once per ticket. While sending, the textarea and every button are disabled and the pressed one reads "Sending…"; an answer failure is a `text-destructive` line above the buttons. |
| `MockupCard` | A scope session's `show_mockups` call, in the needs-you slot, in the same card as `ProposalCard`. A `needs-you` dot, the heading "Check the mockups" with the screen count in `foreground-secondary`, a Light · Dark `Tabs` strip above the screenshot that switches it and the thumbnails, the selected screenshot in a `border` frame (up to 680px wide), its label and a "Covers T2, T3" line when it has refs, a strip of 64px thumbnail buttons (hidden for a single mockup; the selected one, marked `data-selected`, has a 2px `ring`), a feedback textarea, then Keep editing (disabled until there is feedback, and primary once it has) · Looks right (primary until then). The preview and each thumbnail open `MockupViewer` at that mockup, in the chosen theme |
| `MockupViewer` | A full-window `Dialog` (no scrim, radius or border) showing one mockup of a set, opened from `MockupCard`. A 48px header with the label as the title, " · 1 of 3" in `foreground-secondary` tabular figures (hidden for a single mockup) and a "Covers T3" line when it has refs, in an `aria-live="polite"` row. The image is centred, `object-contain`, in a `border` frame with an 8px radius. 40px `ghost` chevron buttons sit 16px in from each edge, each with a tooltip naming its key; at either end the arrow is `aria-disabled` at 40% opacity and nothing wraps, and a single mockup shows no arrows. ← / → step through the set, and Esc or the close X leave, returning focus to the opener |
| `ReadingCard` | A scope session's `confirm_reading` call, in the needs-you slot, in the same card as `ProposalCard`. A `needs-you` dot, the heading, the idea, then **Purpose**, **Affected** and **Touches** sections, an **Unclear** section when non-empty, a feedback textarea, then Correct it (disabled until there is feedback, and primary once it has) · Looks right (primary until then) |
| `BuildCard` | A scope session's `propose_build` call, same card. The heading and one-line call say whether the build is major. A major build lists **Components** (name and role), **Data flow** and **Trade-offs**. A feedback textarea, then an overrule button · Keep editing (disabled until there is feedback, and primary once it has) · Approve (primary until then) |
| `FlowStepTick` | One conversation line per approved scope step ("Reading confirmed", "Build proposal approved", "Build step skipped · why", "Tickets approved"): a 14px `Check` in the `success` role, `text-small`, `foreground-secondary` |
| `FlowSummaryCard` | A scope session's `report_tickets` result as a conversation row: "Tickets created" (or "Stopped after a failed write" with the reason and "Nothing after this was written."), the created keys with an `Epic` tag, an "Updated: …" line, and a primary **Open Backlog** button that refreshes the Backlog and opens it on the repository |
| `QueuedSends` | One 36px `border` row per message held while Claude works, above the composer: a `Queued` tag, the text on one line, "+N attachments", and ghost icon buttons Edit and Cancel with tooltips. Edit swaps the row for a textarea with Save and Discard |
| `ActivityTab` | The pane's Activity body, a scrolling column with 16px between sections and a 12px/500 `muted-foreground` label on each. **Now** is a status dot (`working-dot`, a pulsing `phase-needs-you-dot` when waiting on the operator, `idle-dot` when idle), the label at 14px, and ` · ` with the elapsed time in tabular figures; under it the running call's headline in mono, truncating, with a tooltip. Only the label is a polite live region. **Todos** list one row per item with a 14px icon and an `sr-only` status word: `CircleCheck` in `success-dot` for done (text in `foreground-secondary`), `Contrast` in `working-dot` for in progress (text at 500), `Circle` in `muted-foreground` for pending. With no list a quiet line says Claude made no todo list. **Running · N** holds running subagents (a `Bot` icon, description, mono tag, no Stop) and background tasks; each 36px task row shows a type icon, a truncating description with a tooltip, a mono type tag, and a `Stop` ghost button that opens a confirm dialog. **Recent** rows are 28px: a summary at 13px `foreground-secondary` (an edit's `+N −M` coloured as in `ToolCallRow`) and the time ago on the right. Running and Recent are hidden when empty |
| `SettingsSection`, `SettingsRow` | What General, Connections, Usage & storage and Repositories are built from: a section is an `h2` title in `foreground-secondary` (600 weight), an optional description and right-aligned actions in the title row, over rows. A row is at least 44px with its label and a muted helper line on the left, its control on the right, and a `border` line between rows. A section is never boxed |
| `SettingsCard` | The card the adopt page is built from: `border`, `card` fill, 16px padding, an `h2` title in `muted-foreground`, an optional description, and right-aligned actions in the header row. It remains only until that page moves off it |
| `DataTable` | A semantic table with fixed column widths and one flexible column, a 32px sticky `sidebar` header, 36px rows with a `border` divider, and cells that truncate and never wrap. It shows pages of 50 with a ghost **Load more** below the footnotes. While a `DetailPane` is open, its lower-priority columns are hidden. `DetailFields` is the label and value grid both panes use |
| `SessionPane`, `PaneRail` | The session page's pane: a `Tabs` strip (Activity · Files · Checks) in a `DetailPane` from `lg` up, never closable, and below it a `PaneRail` of icon buttons whose overlay holds the selected tab and closes on Esc, returning focus to its button. A tab's chip carries its count: todos done over total (no chip without a list), files changed, or checks passed over total in `danger` when one failed. A Files row is a 28px collapsible trigger (chevron, path in mono truncating from the left, `+A −D`) that opens its hunks in place; untracked and binary files are tagged and not expandable. A Checks row is the command in mono, a "Ran 3m ago · took 41s" line and a `StatusPill` (Passed, Failed, Running, Not run). A failed row adds a `danger`-bordered block with the error in mono and a **Show in conversation** link that scrolls to and rings that Bash call, closing the rail overlay first |
| `LimitStepper` | A `−`, a number and a `+`, in Settings → General, the only place the session limit is set |
| `DetailPane`, `EmptyState`, `ErrorBanner`, `IconButton` | Layout and states. An `attention` `ErrorBanner` also carries the app-wide older-model warning (§3). `IconButton` is a 24px ghost icon button with a tooltip and an accessible name |

**If a pattern appears twice, it becomes a shared component.** One-off styling inside a screen file is a finding.

**Every interactive element has hover, focus, active and disabled states.**
- Hover: `accent` surface.
- Focus: a 2px `ring` outline offset by 2px. Text areas are the exception: no ring, the caret marks focus.
- Disabled: `faint` glyphs at 50% opacity, with a tooltip saying why.

**Every data region renders all four states:**
- **Loading:** `Skeleton` rows shaped like the real content. A spinner appears only inside a button whose action is running.
- **Empty:** `EmptyState`, which is an icon, one sentence, and the single useful action.
- **Error:** an `ErrorBanner` inside the affected region, saying what failed and how to fix it. A read failure never opens a dialog.
- **Stale:** when a source stops refreshing, the screen header shows "Updated 3m ago" in `attention`. The footer status dot turns `attention`, then `danger`, as an integration's reads go stale; its popover names which one and when it last updated.

**Actions:**
- **Reversible actions apply immediately with a toast:** run, drain, retry. The toast offers Undo where possible.
- **Actions with consequences open an `AlertDialog`:** closing a session (a stage session confirms that it is interrupted and its worktree is kept), stopping a session, pausing a pipeline (it stops its running agents), clearing needs-you, sending an approved PR back, removing a worktree, removing a repository. The dialog states the consequence, and its confirm button names the action ("Stop session", never "OK").
- **A dialog asks one question.** Its buttons are the answers, with a top-right X as cancel. Choosing an answer closes the dialog, shows a loading toast, then a success or error toast. The result never renders inside the dialog.
- **Four dialogs are exceptions.** The plan gate is a wide review surface with inline feedback: the plan scrolls above a Feedback box, so its reading stays in the dialog and only the write moves to a toast. New session and New ticket are forms whose errors are fixed in place. The mockup viewer is a viewing surface, not a question.
- **An action started outside a dialog shows its pending state on its own button.** A failure produces a toast with the reason. Nothing retries on its own, and nothing offers to overwrite a conflicting write.

## 5. Motion and feedback

- Popovers, menus, the detail pane and dialogs enter and leave with a 150ms ease-out fade and a 4px slide.
- The only continuous animation is a soft 2s pulse on the dot of something that needs you: red for anything that needs the operator, or the phase's own colour for a gate such as plan review or a running pipeline session in the sidebar. Amber never pulses.
- Streaming text appears as it arrives, with no typing effect.
- Under the OS reduce-motion setting, every transition is instant and the pulse stops.

## 6. Copy and tone

- Plain, short and factual: say what happened and what to do next.
- Sentence case everywhere, except Settings section titles, which use Title Case ("Set Up port", "Usage Data").
- No exclamation marks, no "Oops", no exaggeration.
- Buttons are verbs naming their result: "Approve plan", "Stop session", "Open PR", "Work on".

**Names:**
- The app is **port**, always lowercase.
- Claude is **Claude**.
- GitHub issues are **tickets** and pull requests are **PRs**.
- Another repo's ticket is `#300` plus a repo tag.

**Display names come from the app's stage and status, never a label string,** so a repository that renames its labels still reads the same. A raw label name appears only in a repository's Labels section under Settings → Repositories.

| Stage | Queued | Running | Waiting on you | Blocked |
| --- | --- | --- | --- | --- |
| plan | Queued | Planning | Plan review | Blocked (changes requested → Replanning) |
| implement | Plan approved | Implementing | Needs you | Blocked |
| review | Waiting for review | Reviewing | Needs you | Blocked |
| revise | Ready to revise | Revising | Needs you | Blocked |
| refresh | Ready to refresh | Refreshing | Needs you | Blocked |
| merge | Ready to merge | n/a | n/a | Blocked |

A merged ticket reads Merged. Escalations, questions, permission prompts and interrupted runs read Needs you; plan approval and merge keep their cell name.

**Held** means the operator (or a stop) paused the ticket and it stays until Resume. It is distinct from the automatic tick holds:

| Situation | Pill label | Dot | Beside text |
| --- | --- | --- | --- |
| Ticket status `held` (operator paused) | **Held** (stage palette) | ring | — |
| `contended` / `check-hold` / `integration-red` / `mergeability-unknown` | **Waiting** (stage palette) | ring | short reason |
| `conflicting` / `integration-green`, app owns dispatch | **Refreshing** (refresh palette) | filled grey | — |
| `conflicting` / `integration-green`, app does not own dispatch | **Waiting** (stage palette) | ring | — |
| `cycle-cap` / `zero-diff` | **Needs you** (needs-you palette) | filled red | short reason |
| `unowned` / `other-operator` / `session-required` | stage name (unchanged) | unchanged | short reason |

A held ticket uses its stage's phase palette with a ring dot, never the `idle` grey. The Needs you screen's group that lists `conflicting` and `cycle-cap` items is headed **Waiting** (key stays `held`).

Auto-plan is a ticket flag shown as an "Auto-plan" tag on the row, not a marker label. **Plan auto-approving** replaces Plan review on an auto-plan ticket the app will act on, using the `working` status, and it does not wait on the operator.

**Every pipeline item is identified by its ticket.** A ticket is one row, `#464 Title`, and its open pull request follows as muted `(PR#537)` text, never as a row of its own. A pull request that closes no ticket is `PR#35 Title` with a "No ticket" tag. A stage session is titled `#464 Title`, and its phase shows on the status dot.

**Formats:**
- Durations: `12m`, `1h 4m`.
- Elapsed: `41s` under a minute, then the duration format.
- Relative time: `2h ago`, with the exact time in a tooltip. Session rows are the exception: they show relative time only, with no exact time.
- Cost: `$0.92`.
- Context: `42%`.

**A message that needs the operator leads with the action:**
- "Review the plan for #305"
- "#24 is asking: which hero layout?"
- "#312 can't be reviewed: its branch conflicts with the base branch. Refresh it."

**Errors name the fix:** "gh is signed out. Run `gh auth login`."

## 7. Agent quick reference

- [ ] Colour only through the §1 roles. No hex, no Tailwind arbitrary colours, no new role without changing this document.
- [ ] Status colour follows §1's status table, and a pipeline phase follows its palette. Red (`needs-you`) means the operator is needed and nothing else does; amber is caution only.
- [ ] No `muted-foreground` text on `muted`/`accent` surfaces, and no `faint` text anywhere.
- [ ] Sizes from §1 and §2 only: 4px grid, 36px rows, 44px headers, 14/13/12/16px type, weights 400/500/600, tabular figures for numbers.
- [ ] Every screen uses `Screen`/`ScreenBody`.
- [ ] shadcn primitives first, then the shared port components in §4. A pattern used twice becomes a shared component.
- [ ] lucide icons only: 16px in the interface, 14px inline in text, one stroke width.
- [ ] Every data region has loading, empty, error and stale states (§4).
- [ ] Reversible actions toast; consequential ones confirm with a named-action `AlertDialog`. A dialog answer closes it and reports through a loading, then a result toast (§4).
- [ ] Phase names come from the role map in §6, never a label string.
- [ ] Copy is sentence case, verb-first buttons, no exclamation marks; messages that need the operator lead with the action.
- [ ] Screenshots in light and dark: run `pnpm screenshots`, Read the screen's PNGs in `apps/desktop/out/screenshots/`, and embed the relevant captures under the pull request's `## Screenshots` (FORMATS.md). A new route gets a capture target in `apps/desktop/tests/visual/targets.mts`.
  - Without a toolchain, download the CI copy into the captures directory so the `artifacts.mjs screenshots` manifest can reference the PNGs: `gh run download <run-id> --repo <owner>/<name> --name screenshots --dir apps/desktop/out/screenshots`.

## 8. The mark

port's mark is a minimal outline sailboat. The sail is one closed shape, joined to the hull only by a short stretch of mast, so its foot floats above the deck.

- **`docs/design/port-mark.svg`** is the canonical mark: a 24×24 view box, stroke-width 1.6, round caps and joins, drawn in `currentColor`. In the sidebar it sits in a 20px `brand` rounded square (5px radius), white, at 70% of the square. In dark mode the square gets its 1px `#52669a` border.
- **`docs/design/port-app-icon.svg`** is the canonical app icon: a 1024px `brand` (`#172554`) square with a 230px corner radius, and the mark in white filling 70% of it. Platform icon files are generated from this file and never edited by hand.
- **Don't** fill the mark in, thicken its line, recolour it outside white, `brand` and `currentColor`, add a wave or scenery to it, or set it next to any Anthropic mark.
