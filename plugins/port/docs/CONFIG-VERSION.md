# Config version

`portVersion` in the config is the `major.minor` of the port that last wrote it, and the plugin and the desktop app share it. **Before any skill acts, it runs `node "${CLAUDE_PLUGIN_ROOT}/tools/config.mjs" check`** — `plugin-cache-clean` is the only exemption. The command prints one line:

- `OK <version>` — carry on.
- `NEWER <repo> <plugin>` — stop: **"This repository's config is port `<repo>`, newer than this plugin (`<plugin>`). Update the plugin, then try again."**
- `UPGRADE <repo> <plugin>` — ask with `AskUserQuestion`: **"This repository's config is port `<repo>`; this plugin is `<plugin>`. Upgrade the config now?"** with **Upgrade** and **Not now**. **Upgrade** runs `/port:init`'s Upgrade path (`config.mjs upgrade`), then carries on. **Not now** stops.
- `UPGRADE-REQUIRED <repo> <plugin>` — the same question with **Upgrade** and **Stop**: the config is too old for the plugin to act on.
- `FAIL <reason>` — no config, or it isn't valid JSON: stop and say so. `/port:init` is the one skill that proceeds on a missing config.

The plugin runs `worktrees.mjs`, `budget.mjs`, `tracker.mjs` and `artifacts.mjs` from its own install folder, as `node "${CLAUDE_PLUGIN_ROOT}/tools/<tool>.mjs"`; no repository holds copies. `commands.worktrees`, `commands.budget`, `commands.tracker`, `commands.tick` and `commands.forensics` are retired, and the upgrade removes them along with their permission rules. `commands.artifacts` stays only for a repository's own CI workflow.
