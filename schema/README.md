# port.config.json schema

`port.config.schema.json` defines the per-repository configuration the pipeline reads. Each managed repository commits its own `.claude/port.config.json`; the installer writes it from `plugins/port/templates/port.config.json`.

Only `repo` is required. Every other key has a default recorded in the schema — but `default` in JSON Schema is documentation, not behaviour: nothing populates a missing value, so each agent and skill applies the defaults itself.

## Validating

`fixtures/` holds configs that must pass and configs that must fail, so a schema change that quietly stops rejecting bad input gets caught.

```bash
python3 -m jsonschema -i schema/fixtures/valid.portfolio.json schema/port.config.schema.json
```

Any draft 2020-12 validator works; the fixtures carry no tool-specific content. Wiring this up as a repeatable check belongs to the ticket that configures this repository's own pipeline.

| Fixture | Asserts |
| --- | --- |
| `valid.minimal.json` | `{ "repo": "..." }` alone is a complete config |
| `valid.portfolio.json` | A single-check, no-engineering-doc repository validates |
| `valid.aplio.json` | Multiple checks with fix commands, the optional module on, and extra allow patterns validate |
| `valid.single-branch.json` | A null `production` with `modules.release: false` validates |
| `invalid.missing-repo.json` | `repo` is required |
| `invalid.bad-repo.json` | `repo` is `owner/name`, not a URL |
| `invalid.unknown-tracker.json` | A tracker other than `github` or `linear` is rejected |
| `invalid.unknown-key.json` | A misspelled key is an error, not silently ignored |
| `invalid.check-missing-run.json` | A check without a command is an error |
| `invalid.release-with-null-production.json` | A null `production` alongside `modules.release: true` is rejected |
| `invalid.null-production-default-release.json` | A null `production` with `modules` omitted is rejected — `release` defaults to true |
| `invalid.bad-post-publish-hook.json` | `release.postPublishHook` must be a string or null, not a number |
| `valid.app-only.json` | `appOnly` with `labels` and `states` overrides validates |
| `invalid.legacy-label-key.json` | A legacy label key under `labels` is rejected |
| `invalid.unknown-state-key.json` | An unknown key under `states` is rejected |
| `invalid.bad-app-only.json` | `appOnly` must be a boolean |
| `valid.ticket-prefix.json` | A `ticketPrefix` such as `ENG` validates |
| `invalid.bad-ticket-prefix.json` | A `ticketPrefix` carrying a separator is rejected |
| `valid.linear.json` | `tracker: "linear"` with `ticketPrefix: "ENG"` validates |
| `invalid.linear-missing-prefix.json` | A `linear` tracker without a `ticketPrefix` is rejected |
| `invalid.linear-hash-prefix.json` | A `linear` tracker with the `#` prefix is rejected |
| `invalid.linear-lowercase-prefix.json` | A `linear` tracker with a lowercase `ticketPrefix` is rejected |

**Ticket prefix.** `ticketPrefix` is stored without a separator: `#` gives `#729`, any other prefix gives prefix-dash-number (`ENG-123`). A `linear` repository must set it to its team key: an uppercase letter, then up to six uppercase letters or digits. It is never overridable from `CLAUDE.md`.

**Labels and states.** Two override maps rename the seven app labels: `labels` for `port` and `needsYou`, `states` for the five states. The casing is used verbatim and matching is case-insensitive. `appOnly` marks a repository the terminal cockpit must refuse. See `plugins/port/docs/STATE.md`.

**What the schema cannot express.** Draft 2020-12 has no way to compare two sibling values, so "`production` must differ from `integration`" is not a schema rule — `/port:init`'s pre-write validation and layer 1's coherence check (`scripts/checks/config.ts`), which compare resolved defaults, enforce it instead.
