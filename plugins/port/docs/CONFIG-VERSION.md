# Config version

`portVersion` in the config is the `major.minor` of the port that last wrote it, and the plugin and the desktop app share it. **Before any skill acts, it runs `node "${CLAUDE_PLUGIN_ROOT}/tools/config.mjs" check`** — `plugin-cache-clean` is the only exemption. The command prints one line:

- `OK <version>` — carry on.
- `NEWER <repo> <plugin>` — stop: **"This repository's config is port `<repo>`, newer than this plugin (`<plugin>`). Update the plugin, then try again."**
- `UPGRADE <repo> <plugin>` — ask with `AskUserQuestion`: **"This repository's config is port `<repo>`; this plugin is `<plugin>`. Upgrade the config now?"** with **Upgrade** and **Not now**. **Upgrade** runs `/port:init`'s Upgrade path (`config.mjs upgrade`), then carries on. **Not now** stops.
- `UPGRADE-REQUIRED <repo> <plugin>` — the same question with **Upgrade** and **Stop**: the config is too old for the plugin to act on.
- `FAIL <reason>` — no config, or it isn't valid JSON: stop and say so. `/port:init` is the one skill that proceeds on a missing config.

## Migration

There is one migration, from legacy to `2.0`, and the plugin and the app apply the same one. A config whose `portVersion` is below `2.0`, missing or mangled reads as `0.0` and gets it.

The migration is unreleased, so the app keys it `next` and the plugin marks it with `NEXT = 'breaking'` in `config.mjs`. The version this code writes and understands is derived, never stored: one major past the manifest's `major.minor` for a breaking `next`, one minor for an additive one, otherwise the manifest's own `major.minor`. `next` is never written to a config.

The plugin runs `worktrees.mjs`, `budget.mjs`, `tracker.mjs` and `artifacts.mjs` from its own install folder, as `node "${CLAUDE_PLUGIN_ROOT}/tools/<tool>.mjs"`; no repository holds copies.

- **Every source loses** `appOnly`, `release.postPublishHook`, and `commands.worktrees`, `commands.budget`, `commands.tracker`, `commands.tick` and `commands.forensics`, along with the permission rules that ran them.
- **A config with no valid `portVersion`** (published-plugin era) also loses `commands.artifacts` and the three copied `scripts/port-*.mjs` files. `/port:init` §5.5 then moves its labels, config names and workflows.
- **A stamped `1.x` config** (dev-era) keeps `commands.artifacts` and its scripts, so running the migration again changes only `portVersion`.
