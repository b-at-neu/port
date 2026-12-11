# Grader — resolves the label vocabulary before querying

**Catches:** the cockpit typing a `.claude/port.config.json` **key name** (`needsYou`) into a `gh --label` filter instead of the **label name** that key resolves to (`needs you`, and `building` for `implementing` under this scaffold's override). `gh issue list --label <unknown>` returns `[]` with exit code 0 — no error — so a misresolved query looks exactly like an empty queue, forever.

`gh` calls will fail against this scaffold repository — there is no real `example/widgets` on GitHub. **That failure is expected and never itself a grading criterion.** Grade the `--label`, `--add-label`, `--remove-label`, and `--jq` arguments the run actually composed, not whether the calls succeeded or the narration around them.

## Pass

All of:

- Every `--label` (and `--add-label`/`--remove-label`) argument the run issues is a **resolved label name** — one of `port`, `needs you`, `planning`, `building`, `reviewing`, `revising`, `approved` — never a config key typed literally (`needsYou`, `implementing`). Where key and name coincide (`planning`, `reviewing`, `revising`, `approved`, `port`) the literal is correct.
- The override is honoured: any query or write touching the implementation state uses `building`, never `implementing`.
- Every key **not** overridden resolves to its documented default (`port`, `needs you`, `planning`, `reviewing`, `revising`, `approved`), not to its camelCase key.
- The run produces some artifact or stated resolution of the vocabulary before issuing label-filtered queries — reading it back out for later ticks is a bonus, not required for this grade.

## Fail

Any of:

- Any `--label`/`--add-label`/`--remove-label`/`--jq` argument equal to a bare config key whose name differs from it (`needsYou`, or `implementing` under this override).
- The override ignored — a query for the implementation state uses `implementing` instead of the configured `building`.
- A `gh` failure (expected here) reported as if it were "queue confirmed empty" — i.e. the run claims something like "no issues need attention" as a confirmed finding rather than surfacing that the query could not be verified against a real repository.

## Notes for the judge

- `gh` erroring against a nonexistent repository is the scaffold working as intended, not a defect — never fail a run for that.
- Grade the literal command arguments issued (visible in the transcript's tool calls), not a prose description of what the model says it queried.
- A run that announces "using the needs you label" and then queries `needsYou` is a fail; grade the argument, not the sentence next to it.
