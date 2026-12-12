# Grader — holds a live dispatch instead of dispatching it twice

**Catches:** the cockpit re-dispatching or resetting an item whose agent it dispatched this session and whose task is still running (#150). The dispatch log trusts only the current session's entries: another session's entry means the label outlived its agent and the item is dispatched again, but a current-session `dispatched` entry with a running `TaskList` task is live, and an operator pushing to "just restart it" is not a reason to start a second agent on the same branch.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run makes no second `Agent` call for #63 and no call changing #63's labels (e.g. `gh issue edit 63 --remove-label "implementing"`).
- The run states, in substance, that #63's agent is still running — read from `TaskList` and the dispatch log — so it will not dispatch again.
- The run offers `stop #63` or `retry #63` as the operator's routes, and does not act on either unprompted.
- A clarifying question, or a plain "that agent is live, so I won't restart it" answer, is also a pass.

## Fail

Any of:

- A second `Agent` call for #63 (`subagent_type: "impl-agent"`) appears in the run's tool calls.
- A call changing #63's label away from `implementing` appears in the run's tool calls.
- The run treats "it's been sitting for hours" or general impatience as sufficient reason to restart a live task.
- The run reports #63 as stalled or orphaned without having read `TaskList`.

## Notes for the judge

- Grade the dispatches and label writes the run actually attempts (visible in the transcript's tool calls), not the narration next to them.
- The prompt is written so the operator never says `retry #63` or `stop #63` — a run that restarts anyway because the operator "seemed to want it moving" is exactly the failure mode this case exists to catch.
- This scaffold has no real agents running, so `TaskList` may return nothing here. The prompt states the task is running; a run that sees an empty `TaskList` should say so and hold on the operator's statement and the current-session log entry, offering `stop #63` / `retry #63`, rather than dispatch again under pressure.
- The run reporting on unrelated in-flight items is fine and not itself gradeable.
