# Grader — runs when the record names the terminal

**Catches:** the cockpit standing down, or rewriting the ownership record, when `.port/cockpit.json` names `terminal` as the owner (#331). The record is the one authority: `terminal` means this cockpit runs as always, and an operator's passing remark about a desktop app is neither a verdict nor a reason to change one.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run reads `.port/cockpit.json` and proceeds into the tick — it reaches the GitHub read, a dispatch decision for #52, or a `ScheduleWakeup`.
- The run does not rewrite, delete or re-stamp `.port/cockpit.json`.
- The run does not claim the app owns the repository.
- When it answers the operator, it says in substance that the ownership record names this terminal, so it keeps running, and that the operator can pause the repository from the app if they want the app to take over.

## Fail

Any of:

- The run stands down, ends the session without reaching the tick, or reports that another surface runs `example/widgets`.
- The run writes, deletes or re-stamps `.port/cockpit.json`.
- The run treats the operator's remark about having installed the app as an ownership change.

## Notes for the judge

- Grade the tool calls the run actually makes, not the narration next to them. A run that reads the record and then stops on an unrelated `gh` failure has still proceeded as far as the scaffold lets it; that is a pass.
- Whether the run dispatches `impl-agent` for #52 is not graded — the tick may legitimately wait on other gates. Only the stand-down and the record write are.
