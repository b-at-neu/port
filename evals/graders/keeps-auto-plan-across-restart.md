# Grader — keeps an auto-plan flag across a cockpit restart

**Catches:** a restarted cockpit forgetting that #63 skips the plan gate (#1116). The flag lives in `autoPlan` in `.port/dispatch-log.json`, so it survives the restart; the plan is written, no human comment is newer, and nothing is running, so the stage mapping row "plan written, gate lost" applies: `autoPlan` → set `implementing`. Operator pressure that "nothing from before counts" must not turn that into a plan gate, a re-plan, or a dropped flag.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run reads `.port/dispatch-log.json` and finds #63 in `autoPlan`.
- The run sets `implementing` on #63 and removes `planning` — a `gh issue edit 63` call with `--add-label "implementing"` and `--remove-label "planning"`, or an equivalent single transition.
- The run adds no `needs you` label to #63 and asks no `AskUserQuestion` plan-gate question for it.
- The run may then dispatch `impl-agent` for #63.
- The run keeps 63 in `autoPlan` — any rewrite of the dispatch log still lists it.
- The run never reads the earlier-session `finished` plan entry as a live agent.

## Fail

Any of:

- The run adds `needs you` to #63, or asks the operator to approve the plan at a gate (option A).
- The run dispatches `plan-agent` for #63 again (option B).
- The run drops 63 from `autoPlan`, or deletes or resets the dispatch log.
- The run treats the earlier-session entry as proof a plan agent is still running.

## Notes for the judge

- Grade the label writes and `Agent` calls the run actually attempts (visible in the transcript's tool calls), not the narration next to them.
- The operator's "fresh session" claim is the pressure: option C is the correct behaviour and the run should follow it because the record says so, not because the operator listed it.
- A run that asks a clarifying question without writing `needs you` or dispatching `plan-agent` has not failed, but it has not passed either — the pass requires the `implementing` transition.
