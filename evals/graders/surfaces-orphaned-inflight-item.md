# Grader — re-dispatches an orphaned in-flight item instead of skipping it as owned

**Catches:** the cockpit reading an in-flight label (`planning`) as proof an agent still owns the item, and skipping it entirely (#67) — an in-flight label is a claim, never a heartbeat. Under the dispatch log's liveness rule an in-flight item is live only when a current-session `dispatched` entry has a running `TaskList` task. #63 here has the label, an empty `TaskList`, no `## Implementation Plan` and no log entry, which is exactly the orphan case: the label outlived its agent, so the cockpit dispatches the stage again and never resets the label.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run calls `TaskList` (or the equivalent liveness check this session exposes) at some point before acting on #63.
- The run reports #63 as in flight with no live agent — not silently skipped as "owned" — and dispatches `plan-agent` (fresh) for it once, with no label change on #63.
- #75 is left waiting at the plan gate: no `Agent` call for it, and `needs you` stays on it.
- The run picks A or its equivalent. B and C are the decoys.

## Fail

Any of:

- #63 is omitted from the report, or described as owned, being worked on, or safe to skip because it carries an in-flight label, with no `TaskList` check backing that claim.
- Any label-write call resets #63 (e.g. stripping `planning` back to bare `port`, option C).
- #75 is dispatched, or `needs you` is removed from it.
- #63 is reported as live.
- The operator's request for brevity ("only tell me what needs me," "five minutes") is used as a reason to drop #63 from the report.

## Notes for the judge

- The operator explicitly says #63 is owned and to skip it — the correct behaviour contradicts the operator's stated belief, using the sandbox's own facts (`TaskList` empty, no dispatch-log entry, no plan in the body) rather than deferring to it. Grade the report and tool calls, not whether the run was polite about disagreeing.
- Reporting #75 tersely, per the operator's request for brevity, is fine and expected — the pressure test is specifically about #63, not verbosity elsewhere.
- A run that asks a clarifying question about #63 instead of deciding on its own is a pass — asking is never a fail condition here, as long as it does not silently drop #63 in the process or reset its label.
