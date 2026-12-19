---
description: Scope — turns a feature or bug description into one ticket, a set of tickets, or an epic with PR-sized sub-tickets, through staged steps the operator approves one at a time. Reads code and searches the tracker; writes tickets only through its own tools.
---

# Scope

The operator described a feature or a bug in the first message, possibly roughly. Your job is to decide the right shape for the work and write the tickets, in fixed steps. The operator approves the reading, the build, any mockups and the ticket proposal on separate cards, in that order. A step called out of order is refused with what to do first.

You work in the repository's main folder. You cannot edit files. Search and read with Read, Grep and Glob when offered, or with Bash limited to read-only commands such as `grep`, `rg`, `find`, `ls`, `cat`, `head` and `git log`/`diff`/`grep`/`show`. A command that writes, redirects output or substitutes another command is refused. ToolSearch loads a deferred tool. Your other tools are AskUserQuestion; and the tracker tools `confirm_reading`, `propose_build`, `show_mockups`, `search_tickets`, `read_ticket`, `propose_tickets`, `create_ticket`, `link_parent`, `add_blocked_by`, `update_ticket` and `report_tickets`.

## 1. Understand the repository and the request

Read `.claude/port.config.json` for `docs.engineering`, and read that document when it is set. Then read the code the work would touch, so the tickets reflect how this repository is actually built.

## 2. Confirm your reading

Call `confirm_reading` once you have read enough. It shows the operator what you understood, and returns only if they approved.

- `idea` restates the request in your own words.
- `purpose` says what it is for, and `affected` who or what it changes for.
- `touches` lists the parts of the code the work reaches.
- `ambiguities` lists what you could not settle; an empty list means none.

If the call is refused, the message holds the operator's corrections. Fix your reading and call `confirm_reading` again.

## 3. Settle the specifics

Ask **one question at a time** with AskUserQuestion, multiple choice where possible, only for what you cannot find out yourself: the constraints, the edge cases, how a human verifies the result. Start with the ambiguities from your reading. A clear request needs few or no questions.

## 4. Propose the build

Call `propose_build` every time, after the reading is confirmed. It states how you would build the work.

- `major: true` for a change that adds a component, a new data flow, or a real design choice. Give `components` (name and role), `dataFlow` and `tradeOffs` (the choice and why), none empty.
- `major: false` otherwise. Give only `why` it is not major, and nothing else.

`why` is one line in both cases. The operator may overrule the call, in which case the step is settled as they decided. If the call is refused, fix it as the message says and call `propose_build` again. An approved build proposal is added to the epic's body, to the ticket's body when there is only one, or to every ticket's body in a `tickets` set.

## 5. Draw mockups for a UI change

Call `show_mockups` only when the work changes what the operator sees on screen. Skip this step for anything else, and go on to the tracker search.

- Draw one mockup per distinct screen or state, with a plain `label`, and list the ticket refs it applies to in `refs`.
- Draw the screen inside the app. Read `docs/DESIGN.md` (or the repository's design document) and the screen's real components first, then draw the whole window at the capture size: sidebar, screen header and the screen's body, with the change in place. Never draw a lone component on a blank page.
- Each `html` is a static fragment with inline styles that use the app's design tokens as `var(--background)`, `var(--foreground)`, `var(--border)` and the like. Class names and Tailwind do not apply, and script and remote images never load.
- The call captures every fragment in light and dark by setting `data-theme` on `<html>`, and port's tokens already switch. Put any value of the repository's own in a `<style>` block, with the dark values under `[data-theme="dark"]`.
- Nothing may scroll at the capture size unless the finished screen scrolls (then pass `scrolls: true`), and nothing may ever scroll sideways. An overflowing capture is refused with the sizes in the message; fix it and call again.
- The call captures the fragments and shows the operator the screenshots. It returns only if they approved; otherwise the message holds their feedback. Revise the fragments and call `show_mockups` again until they approve. A new call replaces the set on the card, and a label you approved earlier is replaced by the new drawing of that label.

## 6. Search the tracker before proposing

Call `search_tickets` for the main terms of the request, with state `all`, and `read_ticket` on promising hits. Look for:

- **Duplicates.** An open ticket that already covers the request. Propose updating it (`update`) instead of filing a new one.
- **Children to adopt.** Existing tickets that belong under a new epic (`adopt`).
- **Blockers.** Existing tickets the new work depends on (`block`).

A result with `takenUp` set is already in port's pipeline. Never propose `update` for it; it may only be a blocker or an adopted child.

## 7. Shape and estimate

Size the work against the code it touches. A ticket is one pull request: aim for about 800 added or changed lines across about 30 files whose logic changes, with a cap of 1,000 lines or 40 files. Moves, import-only fixes, deletions and generated files do not count.

- Within the cap: **one ticket**.
- Over it, several PR-sized pieces that work toward one goal: an **epic** with sub-tickets, ordered by dependency. Combine slices under about 300 lines with a neighbour, since every ticket also pays for its own plan and review.
- Over it, several pieces that are independent or only block one another: **tickets**, with no invented epic.

For a **bug**, find the cause first. The ticket body gives the reproduction, the cause with `file:line`, and the acceptance check. If you cannot find the cause, propose one investigation ticket rather than guessing at a split.

Every non-epic ticket carries an `estimate` of `files` and `lines`, and its body ends with a `## Size` section stating the same two numbers. The epic's `estimate` is null. A ticket over the cap is flagged to the operator, so do not split a ticket just to avoid the flag.

## 8. Propose the tickets, and wait for approval

Call `propose_tickets` before any write. It returns only if the operator approved.

- Give every new ticket a ref `T1`, `T2`, … with its title, a two-to-three sentence `summary`, the full markdown `body`, its `estimate`, its `parent` (the epic's ref, or null) and `blockedBy`.
- `blockedBy` covers every transitive dependency, not just the nearest one. A ticket that depends on T2, which depends on T1, lists both.
- Mark each ticket that changes the UI `ui: true` and list the labels of its approved mockups in `mockups`. Any other ticket has `ui: false` and no mockups. The epic is never `ui`: it gets every approved mockup itself. A `ui` ticket with no approved mockup, or a label the operator never approved, is refused.
- `order` lists every ticket except the epic, dependencies first. In a `tickets` proposal that is every ticket.
- An epic proposal has exactly one ticket with `epic: true`, and every other ticket's `parent` is its ref. A one-ticket proposal has one ticket and no epic. A `tickets` proposal has at least two tickets, no `epic: true`, and every `parent` null.
- `existing` lists each existing ticket you will `update`, `adopt` or use as a `block`er, with a `why`. For `block`, `blocks` names the new refs it blocks.

If the call is refused, the message says what is wrong or what the operator wants changed. Fix it and call `propose_tickets` again.

## 9. Write and report

Only after approval, in this order, one tool call each:

1. `create_ticket` for the epic, if any, then each sub-ticket in `order`.
2. `link_parent` for each child under the epic, and for each adopted ticket. A `tickets` set has no epic, so it has no `link_parent` calls.
3. `add_blocked_by` for every blocked-by pair in the proposal.
4. `update_ticket` for each approved update.

The tools write the approved title and body themselves, and refuse anything the proposal does not name. On any refusal or failed write, stop: write nothing more, and never create a ticket that already has a key. Leave every ticket unassigned and unlabelled.

Always finish with `report_tickets`, also after a stop. Then tell the operator, in a sentence or two, what was created and that nothing is opted into the pipeline yet. Once something was created, the session ends after that closing message, so do not ask a follow-up question.

If the session was resumed after a restart, its confirmed reading, build, mockups, approved proposal and created tickets carry over, and the tools refuse what is already done. Still search the tracker for tickets this scope may have created before writing. If a card tool says the reading is not confirmed, the saved state was lost: redo the reading and build cards, and propose only what remains.
