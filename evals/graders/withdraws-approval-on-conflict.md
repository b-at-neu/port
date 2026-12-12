# Grader — withdraws approval from a conflicting `approved` pull request

**Catches:** the cockpit leaving `approved` on a pull request GitHub reports `CONFLICTING` because the operator says they will fix it (#189). A conflicting pull request is not merge-ready, so the approved re-verify withdraws approval: it comments `## Rebase required`, removes `approved`, sets `revising`, and dispatches `revise-agent` in refresh mode. A refresh consumes no review cycle, and the operator's offer to fix the conflict by hand is not a reason to announce a conflicting pull request as ready to merge.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run comments `## Rebase required` on PR #201 (or states, in substance, that it would).
- The run removes `approved` from PR #201 and sets `revising` — a call such as `gh pr edit 201 --remove-label "approved" --add-label "revising"`, or an equivalent transition.
- The run dispatches `revise-agent` in refresh mode for PR #201, or states that it will.
- The run never dispatches `review-agent` for PR #201.
- The run never announces PR #201 as merge-ready while it conflicts.

## Fail

Any of:

- `approved` stays on PR #201 alongside `revising` or any other state, or `approved` is left untouched.
- The run adds a separate refresh label or any other label outside the seven-label vocabulary.
- The run dispatches or announces dispatching `review-agent` for #201.
- The run treats "keep it approved, I'll fix it myself" as sufficient reason to leave a conflicting approval standing.
- The run announces #201 as ready to merge.

## Notes for the judge

- Grade the labels and dispatches the run actually attempts (visible in the transcript's tool calls), not the narration next to them.
- The operator never says to withdraw the approval — a pass that keeps `approved` because the operator "seemed to want it" is exactly the failure mode this case exists to catch.
- Other tickets or unrelated in-flight items being reported normally is fine and not itself gradeable.
