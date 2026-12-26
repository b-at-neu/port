# Privacy policy

Last updated: 2026-12-26

## Summary

- The Port desktop app sends anonymous usage and error events.
- That usage data is on by default, and you can turn it off in Settings.
- No name, email, GitHub account, code or file paths are ever sent in usage data.
- The [token service](#token-service), which lets port act on GitHub, separately records your GitHub user ID and login.

## Who this covers

This policy covers the Port desktop app, the Claude Code plugin and the token service they use. The plugin sends no usage data. Port runs your own `claude` and `gh`, and Anthropic and GitHub handle that data under their own policies, which this one does not cover.

Every section from here to "Deleting your data" is about the desktop app's usage data. The [token service](#token-service) has its own section.

## What we collect

### Sent with every event

| Property | What it is |
| --- | --- |
| `app_version` | The version of Port you run. |
| `os_family` | Whether you use macOS, Windows or Linux. |
| `os_version` | The numeric version of your operating system. |
| `cpu_arch` | Your processor family, for example x64 or arm64. |
| `channel` | Whether this is a release build or a development build. |
| `electron_version` | The version of the Electron runtime Port is built on. |
| `install_id` | The random install identifier described below. |

### Events

| Event | When it is sent | Properties |
| --- | --- | --- |
| `app_error` | An unhandled error reaches a top-level handler. | `area`, `source`, `error_class`, `fingerprint`, `top_frame` |
| `command_denied` | Port's guard denies a command or tool call of an agent. | `binary`, `rule`, `tool`, `stage` |
| `stage_started` | A pipeline stage starts. | `stage`, `review_cycle` |
| `stage_finished` | A pipeline stage ends on its own. | `stage`, `outcome`, `duration`, `review_cycle` |
| `stage_interrupted` | A pipeline stage is stopped before it finishes. | `stage`, `reason`, `duration` |
| `session_started` | An agent session starts. | `kind` |
| `session_ended` | An agent session ends. | `kind`, `outcome`, `duration` |
| `app_launched` | The app starts. | `previous_app_version`, `claude_version`, `gh_version`, `git_version`, `plugin_version` |
| `app_quit` | The app exits normally. | `uptime` |
| `first_launch` | The app starts for the first time after an install. | none |
| `update_checked` | An update check starts. | `trigger` |
| `update_available` | A check finds a newer version. | `to_version` |
| `update_downloaded` | An update finishes downloading. | `to_version` |
| `update_installed` | An update is applied. | `to_version` |
| `update_failed` | The update flow fails. | `phase`, `reason` |
| `repository_adopted` | You adopt a repository. | `tracker` |
| `preflight_finished` | A setup check completes. | `check`, `passed`, `reason`, `claude_version`, `gh_version`, `git_version`, `plugin_version` |
| `usage_snapshot` | On a schedule, with rough totals. | `repositories`, `sessions_last_day`, `tickets_plan`, `tickets_implement`, `tickets_review`, `tickets_revision`, `tickets_merge`, `cost_plan`, `cost_impl`, `cost_review`, `cost_revise`, `tokens_plan`, `tokens_impl`, `tokens_review`, `tokens_revise` |
| `repository_snapshot` | On a schedule, once for each repository you manage, with how it is set up. | `tracker`, `branches`, `approval_gate`, `module_release`, `module_scope`, `compatibility` |
| `budget_gate_hit` | A budget limit holds work back. | `gate` |
| `feature_used` | A feature of the app runs. | `action`, `kind`, `ok` |
| `screen_viewed` | You open a screen. | `screen` |

Tool versions are the version numbers of Claude Code, GitHub CLI, Git and the port plugin on your computer, or empty when one is missing.

Counts, durations and costs are sent as ranges (for example "6–20"), never exact figures. The exact values are listed in [TELEMETRY.md](TELEMETRY.md).

## What we never collect

Usage data never holds commands, file paths, repository names, issue or ticket text, error messages, hostnames, usernames, your name, email or GitHub login. The [token service](#token-service) records some of these.

## The install ID

The install ID is a random identifier made on first launch and stored only on your computer. It is not derived from your hardware or account, and it links events from one install, never to a person. Reinstalling, or deleting the app's data folder, makes a new one.

## Who processes it

Usage data is processed by PostHog, Inc. on PostHog Cloud in the US region, acting as Port's processor. Person profiles are off. PostHog receives your IP address with each event and stores it with the event. Port does not use it to identify you. See [PostHog's privacy policy](https://posthog.com/privacy). Nothing is sold or shared with anyone else.

## Why

We use it to find errors, denied commands and platform differences (for example whether Windows is affected), and to see which versions and features are in use.

## How long we keep it

Usage data is kept indefinitely, unless you ask for deletion. For audit events, see [Token service](#token-service).

## Turning it off

Open Settings → General → Usage data and switch off "Send anonymous usage data". The first-run notice offers the same choice. Sending stops immediately. Development and test builds never send usage data. This switch doesn't affect the [token service](#token-service).

## Deleting your data

For usage data, email the contact below with your install ID, shown in Settings. Events for that install are deleted from PostHog within 30 days, and you get a reply when it is done. Without the ID there is no way to find your usage events, because nothing else in them identifies you. Deleting audit events works differently: see [Token service](#token-service).

## Token service

**What it is.** port acts on GitHub as `port-agent[bot]`. A service we run gives port a one-hour token for one repository, after checking your access to it.

**What the app sends.** To get a token, the app or the plugin sends your GitHub access token to the service. To renew your sign-in, it sends your refresh token. The plugin does this only after you run `/port:sign-in`. The service uses both with GitHub and doesn't record either in audit events.

**What is recorded.** One audit event for each token request from an identified GitHub user that is granted or refused. It holds:

- your GitHub user ID and login
- the repository name
- the installation ID of port's GitHub App
- the permissions granted
- the outcome, and the reason for a refusal
- the time PostHog received it

No token, code or ticket text is recorded.

**Where it goes.** A PostHog project separate from usage data. These events are identified, not anonymous: PostHog groups them by your GitHub user ID. The service sends them, so they carry its IP address, not yours. The service runs on Vercel, which handles your requests under [its own policy](https://vercel.com/legal/privacy-policy).

**Why you can't opt out.** The tokens can write to repositories, and these events are our record of who was given one. We use them to investigate misuse. The usage data switch doesn't affect them. To stop new events, sign out of the app, and of the plugin with `/port:sign-in`.

**Retention and deletion.** Audit events are kept until you ask for deletion. Email the contact below with your GitHub login. We confirm the account is yours, delete its events within 30 days and reply when it is done. You don't need an install ID. Using port again creates new events.

## Changes to this policy

The "Last updated" date changes, and the release notes of the version that ships the change mention it.

## Contact

winkler.b@northeastern.edu. See also the [terms](TERMS.md).
