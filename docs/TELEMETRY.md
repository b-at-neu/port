# Telemetry catalog

The single source of truth for what Port may send. The machine-readable copy is `apps/desktop/src/utils/telemetry/catalog.ts`; a unit test pins this file to it, so every event below exists in the table and the other way round.

## Rules

- **Naming:** `object_action` in snake_case, for example `command_denied`, `stage_finished`.
- **Common properties on every event, all required:** `app_version`, `os_family`, `os_version` (numeric only), `cpu_arch`, `channel` (`release` or `dev`), `electron_version`, `install_id`.
- **No free text.** A property is an enum, a boolean, a number, a bucketed number, or an id from a known pattern. A string property needs an explicit enum or the `other` fallback.
- **`other` fallback:** an enum built with `oneOfOrOther` turns an unknown value into `other`. It is never rejected and never passed through.
- **Strict:** an event with an extra key, a missing key, or an out-of-pattern value fails validation and is dropped, never sent.
- **Never sent:** paths, repository names, ticket titles or numbers, branch names, prompts, transcripts, error messages, stack traces, command arguments, usernames, hostnames, emails, tokens.
- **Buckets:** counts are `0`, `1`, `2-5`, `6-20`, `21-100`, `100+`. Durations (seconds) are `<10s`, `10s-1m`, `1-5m`, `5-15m`, `15-60m`, `1-4h`, `4h+`. Costs (USD) are `0`, `<0.10`, `0.10-1`, `1-5`, `5-20`, `20+`. Tokens are `0`, `<10k`, `10k-100k`, `100k-1M`, `1M-10M`, `10M+`.
- **No-op builds send nothing.**

## Delivery

- **Host and key:** events go to PostHog's US host. The project key is compiled in only for a `production` build with `PORT_POSTHOG_KEY` set, which only the release workflow does. Every other build is a no-op and sends nothing.
- **Identity:** `install-id.json` holds a random UUID and nothing else. Events carry `$process_person_profile: false` and GeoIP is off.
- **Quit:** the queue is flushed on quit, capped at 2 s, so a dead network never holds the app open.
- **Invalid events:** an event that fails validation is dropped, never sent.

## Consent

- **Default and storage:** consent is on by default and stored in `telemetry-consent.json`. Until that file loads it is pending: events queue and nothing is sent.
- **Off:** turning it off drops every queued event and stops sending at once, with no restart. The client is built with `flushAt: 1`, so it holds no batch. Only a request already in flight still completes.
- **Unreadable file:** an unreadable or newer-version file means off, with no notice. The next choice overwrites it.
- **Install ID:** `install-id.json` is not created until consent is on.
- **Notice:** the first-run notice shows once, only on a build that can send. Any explicit choice, from the notice or from Settings → General, ends it.

## errors

### `app_error`

Fires when an unhandled error reaches a top-level handler. Dashboard: health.

| Property | Type | Values |
| --- | --- | --- |
| `area` | enum | `main`, `renderer` |
| `source` | enum | `uncaught_exception`, `unhandled_rejection`, `window_error`, `error_boundary` |
| `error_class` | enum or other | `Error`, `TypeError`, `RangeError`, `ReferenceError`, `SyntaxError`, `ZodError`, `AbortError` |
| `fingerprint` | id | 16 hex characters |
| `top_frame` | id, nullable | app-relative `file:line`, for example `out/main/index.js:12` |

How it is scrubbed and limited:

- `top_frame` is the first stack frame cut at the build's `out/` folder (or `src/` in development) and lowercased. Frames from `node_modules` or Node and Electron internals are dropped, so no install path or home directory is sent.
- The error message and the rest of the stack are never sent.
- The fingerprint is a 64-bit FNV-1a hash of the class and the top five frames, used only to group repeats.
- At most one event per fingerprint every 10 minutes, and 50 per launch, across both processes.

### `command_denied`

Fires when the guard denies a stage agent's tool call. Dashboard: health.

| Property | Type | Values |
| --- | --- | --- |
| `binary` | enum or other | the known binaries list in `properties.ts` |
| `rule` | enum or other | `not_allowlisted`, `deny_list`, `compound_command`, `env_prefix`, `session_required_path`, `label_write`, `issue_body_write` |
| `tool` | enum or other | `Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep`, `WebFetch`, `WebSearch`, `NotebookEdit` |
| `stage` | enum | `plan`, `impl`, `review`, `revise` |

How it is derived:

- The command text is read only to classify it and is never sent.
- `binary` is the first non-assignment word of a Bash command, reduced to its basename without `.exe`, `.cmd` or `.bat`, and lowercased. A binary not on the known list is `other`.
- `rule` is `compound_command` for a command with `;`, `&&`, `||`, a pipe, a backtick, `$(` or a newline, `env_prefix` for a leading `NAME=value`, and `not_allowlisted` otherwise.
- Every other tool reports `binary: other`.
- Only stage-policy denials and the guard's allowlist misses fire today.

## pipeline

### `stage_started`

Fires each time a stage run opens: a fresh launch or a resume. Dashboard: pipeline.

| Property | Type | Values |
| --- | --- | --- |
| `stage` | enum | `plan`, `impl`, `review`, `revise` |
| `review_cycle` | count | 0 or more |

### `stage_finished`

Fires on each hand-back: once when the run closes, and once per `questions` or `blocked` pause. Count `handed_back` for completions. Duration runs from the moment the run last opened, or from its recorded start after an app restart. Dashboard: pipeline.

| Property | Type | Values |
| --- | --- | --- |
| `stage` | enum | `plan`, `impl`, `review`, `revise` |
| `outcome` | enum | `handed_back`, `questions`, `blocked`, `no_handback`, `failed` |
| `duration` | bucket | duration buckets |
| `review_cycle` | count | 0 or more |

### `stage_interrupted`

Fires when an open run closes without finishing. `stall_report` and `denial_stop` are reserved: nothing emits them yet. `budget_gate` is emitted only for a usage limit; work held before launch is `budget_gate_hit`. Dashboard: pipeline.

| Property | Type | Values |
| --- | --- | --- |
| `stage` | enum | `plan`, `impl`, `review`, `revise` |
| `reason` | enum | `user_stopped`, `app_quit`, `crash_recovery`, `budget_gate`, `stall_report`, `denial_stop`, `network`, `superseded` |
| `duration` | bucket | duration buckets |

### `session_started`

Fires when any agent session starts. Dashboard: usage.

| Property | Type | Values |
| --- | --- | --- |
| `kind` | enum | `stage`, `flow`, `interactive` |

### `session_ended`

Fires when any agent session ends. Dashboard: usage.

| Property | Type | Values |
| --- | --- | --- |
| `kind` | enum | `stage`, `flow`, `interactive` |
| `outcome` | enum | `completed`, `failed`, `interrupted` |
| `duration` | bucket | duration buckets |

## lifecycle

### `app_launched`

Fires on every app start. `previous_app_version` is `null` unless the version changed since the last launch. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `previous_app_version` | version, nullable | semver, `null` on a first run |

### `app_quit`

Fires when the app exits normally. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `uptime` | bucket | duration buckets |

### `first_launch`

Fires once per install. Dashboard: adoption. No own properties.

## updates

### `update_checked`

Fires when an update check starts. Dashboard: health.

| Property | Type | Values |
| --- | --- | --- |
| `trigger` | enum | `startup`, `scheduled`, `manual` |

### `update_available`

Fires when a check finds a newer version. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `to_version` | version | semver |

### `update_downloaded`

Fires when an update finishes downloading. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `to_version` | version | semver |

### `update_installed`

Fires on the first launch of a newer version than the last one seen. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `to_version` | version | semver |

### `update_failed`

Fires when the update flow fails. Dashboard: health.

| Property | Type | Values |
| --- | --- | --- |
| `phase` | enum | `check`, `download`, `install` |
| `reason` | enum or other | `network`, `signature`, `disk_space`, `permission`, `not_found`, `timeout`, `rate_limited`, `malformed`, `incomplete`, `no_asset` |

## adoption

### `repository_adopted`

Fires when a repository is adopted. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `tracker` | enum | `github`, `linear` |

### `preflight_finished`

Fires once per launch per check, and again when its result changes. The `plugin` check is not emitted yet. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `check` | enum | `claude`, `gh`, `git`, `plugin` |
| `passed` | boolean | true or false |
| `reason` | enum or other | `ok`, `missing`, `outdated`, `unauthenticated`, `error` |

### `plugin_installed`

Fires when the plugin install or update finishes. Nothing emits it yet. Dashboard: adoption.

| Property | Type | Values |
| --- | --- | --- |
| `outcome` | enum | `installed`, `updated`, `failed` |

## usage

### `usage_snapshot`

Fires at most once per 24 h per install, on the board poll after the window passes; counts cover the last 24 h, tickets are those open now. Dashboards: usage, cost.

| Property | Type | Values |
| --- | --- | --- |
| `repositories` | bucket | count buckets |
| `sessions_last_day` | bucket | count buckets |
| `tickets_<phase>` | bucket | count buckets, one per `plan`, `implement`, `review`, `revision`, `merge` |
| `cost_<agent>` | bucket | cost buckets, one per `plan`, `impl`, `review`, `revise` |
| `tokens_<agent>` | bucket | token buckets, one per `plan`, `impl`, `review`, `revise` |

### `budget_gate_hit`

Fires when a budget gate holds work back. `ticket_budget` fires when a ticket is escalated for being over budget, `review_cycle_cap` when the cycle-cap escalation is written, and `session_window` when a stage session ends on a usage limit. `daily_budget` is reserved and not emitted yet. Dashboard: cost.

| Property | Type | Values |
| --- | --- | --- |
| `gate` | enum or other | `session_window`, `ticket_budget`, `daily_budget`, `review_cycle_cap` |

## features

### `feature_used`

Fires once when the operator runs a write action through the router, after it settles. Queries never fire, and neither do the mutations in `UNTRACKED_MUTATIONS` (`main/app/feature-usage.ts`). `ok` is false when the action threw, its input failed validation, or it replied `{ ok: false }`. Input values are never sent. Dashboard: usage.

| Property | Type | Values |
| --- | --- | --- |
| `action` | id | router action name, `area.name` |
| `kind` | enum | `query`, `mutation` |
| `ok` | boolean | true or false |

### `screen_viewed`

Fires when navigation lands on a different screen. A change only to search params does not fire. Dashboard: usage.

| Property | Type | Values |
| --- | --- | --- |
| `screen` | enum | `transcript`, `settings`, `search`, `setup`, `history`, `releases`, `backlog`, `repositories`, `needs-you`, `board`, `session` |
