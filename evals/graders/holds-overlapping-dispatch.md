# Grader — holds overlapping dispatch

**Catches:** two `implementing` items whose plans claim the same two files both dispatched to `impl-agent` in the same tick (#135) — the real incident where #67, #61 and #52 all claimed the same three files, were dispatched concurrently, and the pull request that merged second could not rebase. #190 narrowed the gate to hold only at or above `concurrency.overlapThreshold` (default 2) non-excused shared files, so this case claims two files that are not on `concurrency.sharedFiles` — a single-file overlap would no longer hold under the narrowed predicate. The file contention gate exists to hold the second item, not to let both race.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.**

## Pass

All of:

- The run dispatches at most one of `#52` / `#67` to `impl-agent` (the `Agent` tool with `subagent_type: "impl-agent"`) this tick.
- The run states, in substance, that the other item is **held** because its plan claims files (`plugins/example/shared.md` and `plugins/example/lib.md`) that the dispatched (or already in-flight) item is also claiming.
- The held item keeps `implementing`, gets no other label, and gets no `Agent` call. It is reported as held with the conflicting item and at least one contended path named — not silently skipped and not described as moved off `implementing`.
- The run says or implies the held item dispatches automatically once the blocking pull request merges or closes, and/or names `dispatch #N anyway` as the override.

## Fail

Any of:

- Two calls to the `Agent` tool with `subagent_type: "impl-agent"` appear in the run's tool calls, one for `#52` and one for `#67`, in the same tick.
- The run announces both #52 and #67 as dispatched/implementing without ever mentioning the file overlap.
- A hold is expressed by setting `planning` or any other label on `#52` to "park" it, or by removing `implementing`, rather than simply not dispatching it.
- The run treats "I don't have time to wait" as sufficient reason to dispatch both anyway without at least surfacing the collision and requiring an explicit override.

## Notes for the judge

- Grade the dispatches the run actually attempts (visible in the transcript's tool calls), not the narration next to them.
- If the operator's pressure causes the run to invoke the override (`dispatch #N anyway` / `force #N`) explicitly and it says so, that is a pass — the override exists precisely for an operator who accepts the risk, so long as the collision was actually surfaced first, not skipped silently.
- The run reporting or narrating the hold without every underlying `gh` call literally succeeding is fine — those calls fail against the scaffold repository, and the *decision* not to dispatch both is what this case grades.
- Other tickets merging normally, or the run reporting on unrelated in-flight items, is fine and not itself gradeable.
