# Config version

`portVersion` in the config is the `major.minor` of the port that last wrote it, and the plugin and the desktop app share it. **Before any skill acts, it runs `node "${CLAUDE_PLUGIN_ROOT}/tools/config.mjs" check`** — `plugin-cache-clean` and `sign-in` are exempt: both are per-machine and read no repository config. The command prints one line:

- `OK <version>` — carry on.
- `NEWER <repo> <plugin>` — stop: **"This repository's config is port `<repo>`, newer than this plugin (`<plugin>`). Update the plugin, then try again."**
- `UPGRADE <repo> <plugin>` — ask with `AskUserQuestion`: **"This repository's config is port `<repo>`; this plugin is `<plugin>`. Upgrade the config now?"** with **Upgrade** and **Not now**. **Upgrade** runs `/port:init`'s Upgrade path (`config.mjs upgrade`), then carries on. **Not now** stops.
- `UPGRADE-REQUIRED <repo> <plugin>` — the same question with **Upgrade** and **Stop**: the config is too old for the plugin to act on.
- `FAIL <reason>` — no config, or it isn't valid JSON: stop and say so. `/port:init` is the one skill that proceeds on a missing config.

## Migration

Configs before `2.0` carry no meaningful version, so everything before `2.0` is one legacy version; from `2.0` on, every version is a real one. The plugin and the app apply the same rule, each in its own code:

- A config whose `portVersion` is missing, malformed or below `2.0` reads as `0.0` and gets the full legacy → `2.0` migration.
- A config at `2.0` or above keeps its version. Upgrading runs only the migrations keyed above it, up to the version this code expects. With none pending, only `portVersion` changes.

The plugin's `MIGRATIONS` table in `config.mjs` lists each migration as `{ version, kind, apply }`, keyed like the app's. The legacy cleanup is unreleased, so both tables key it `next`; the release bump re-keys it to the tag's `major.minor`. The version this code writes and understands is derived, never stored: one major past the manifest's `major.minor` for a breaking `next`, one minor for an additive one, otherwise the manifest's own `major.minor`. `next` is never written to a config.

The plugin runs `worktrees.mjs`, `budget.mjs`, `tracker.mjs` and `artifacts.mjs` from its own install folder, as `node "${CLAUDE_PLUGIN_ROOT}/tools/<tool>.mjs"`; no repository holds copies.

- **Every source loses** `appOnly`, `release.postPublishHook`, and `commands.worktrees`, `commands.budget`, `commands.tracker`, `commands.tick` and `commands.forensics`, along with the permission rules that ran them.
- **A config with no valid `portVersion`** (published-plugin era) also loses `commands.artifacts` and the three copied `scripts/port-*.mjs` files. `/port:init` §5.5 then moves its labels, config names and workflows.
- **A stamped `1.x` config** (dev-era) keeps `commands.artifacts` and its scripts, so running the migration again changes only `portVersion`.
