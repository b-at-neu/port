# Repository map

**This repository ships two products: the plugin (`plugins/port/`) and the desktop app (`apps/desktop/`).** They share one version and one config contract (`schema/port.config.schema.json`), and each owns what it runs: the app packages its own artifacts checker and its own stage prompts, and never reads a file under `plugins/port/` at run time.

**A file under `plugins/port/` is read by a stranger's install; a file outside it is not.** That is the one organizing principle behind every placement below. Its corollary: a shipped file may reference only other shipped paths — a reference from `plugins/port/**` to a repository-only doc dangles in every adopter's plugin cache, because that doc never leaves this checkout.

**`Ships`** is binary, never hedged: **yes** means the path is present in an adopter's `${CLAUDE_PLUGIN_ROOT}` and reachable from a shipped file; **no** means it exists only in this checkout. Every row below is the literal `yes` or `no` — there is no third value, because the whole point of the column is that the boundary admits none.

## Map

| Path | Holds | Read by | Ships |
| --- | --- | --- | --- |
| `.claude-plugin/marketplace.json` | The marketplace index naming `./plugins/port` | The plugin client, at install time | no |
| `plugins/.claude-plugin/marketplace.json` | The dev-loop marketplace index (`port-dev`) naming `./port` | The plugin client, for this checkout's local-scope dev loop | no |
| `plugins/port/.claude-plugin/plugin.json` | The plugin manifest; `version` is both the release signal and the on-disk cache key | `/port:init`, the release tooling | yes |
| `plugins/port/agents/` | The plan, impl, review, revise stage prompts | The terminal cockpit's dispatched subagents (the desktop app launches its own `apps/desktop/stage-prompts/` copy) | yes |
| `plugins/port/skills/` | The nine `/port:*` skills | The operator's own session | yes |
| `plugins/port/hooks/` | The guard hook and its classifier | Every dispatched `Bash`/`Edit`/`Write` call | yes |
| `plugins/port/templates/` | Fill-in templates only, written into a managed repository by `/port:init` (permissions, config, workflows) and by `/port:analyze` (the standards documents, the scaffolder/auditor skill archetypes) | `/port:init`, `/port:analyze`, the desktop app's adoption copies | yes |
| `plugins/port/tools/` | Eight scripts, all run in place from the plugin's install folder as `node "${CLAUDE_PLUGIN_ROOT}/tools/<tool>.mjs"` and never copied into a managed repository: `config.mjs` (writes, version-checks and upgrades `.claude/port.config.json`), `artifacts.mjs`, `worktrees.mjs`, `budget.mjs`, `tracker.mjs`, `mockups.mjs` (headless mockup capture for `/port:scope`), `plugin-cache.mjs` for `/port:plugin-cache-clean`, and `github-token.mjs` (device-flow sign-in, token store and one-repository installation tokens) for `/port:sign-in`. This repository's own CI also addresses `artifacts.mjs` through `commands.artifacts` | `/port:init`, this repository's CI and cockpit, `/port:plugin-cache-clean`, `/port:sign-in` | yes |
| `apps/desktop/bin/` | `artifacts.mjs`, the desktop app's own artifacts checker: the engine behind its `check_artifact` stage tool, packaged into the app's resources, and the file an adopted repository's CI downloads. One file, because CI fetches it alone; it starts as a copy of `plugins/port/tools/artifacts.mjs` and is edited here from then on. `bridge/` holds what a session runs to get an installation token, packaged beside it: the `gh` wrapper and its Windows shim `gh.cmd`, the git credential helper and their shared client | The desktop app's sessions, an adopted repository's `artifacts.yml` | no |
| `apps/desktop/src/main/repos/adopt/assets/` | The desktop app's own adoption files: `artifacts.yml`, `permissions.base.json` and `approval-check.yml`. Adoption writes no tracker script | the desktop app's adoption builders | no |
| `plugins/port/data/` | `labels.json`, the seven app labels, and `labels.legacy.json`, the frozen 17 — nothing fills either in | `/port:init`, this repository's layer 1 checks | yes |
| `plugins/port/docs/` | `PIPELINE.md`, `FORMATS.md`, `RECOVERY.md` — the operator's reference | Every terminal-dispatched stage agent and skill, resolved as `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md` (and its two companions) | yes |
| `schema/` | `port.config.schema.json`, the per-repo config contract | An adopter's editor, via the `$schema` key it inherits | no |
| `scripts/` | TypeScript, type-stripped at load with zero runtime dependencies. The layer 1 static checks, the committed file-size limit, the comment ratchet (`scripts/checks/comments.ts`), and the allowlist-portability classification (`scripts/checks/portability.ts`) and their shared ratchet pattern. Port's own release bump (`scripts/bump-version.ts`, which resolves `next` migrations) and the strict release check that confirms it on pull requests into the production branch (`scripts/release-check.ts`). The cockpit's decisions are prose in `skills/pipeline/TICK-PROSE.md`, with no tick engine in `scripts/` | Contributors, CI | no |
| `evals/` | Layer 3 behavioural eval cases and graders | Contributors, CI (gated) | no |
| `docs/` | Contributor-facing reference (`TESTING.md`, `USAGE.md`, `COORDINATION.md`, `TELEMETRY.md`), the user-facing privacy policy and terms (`PRIVACY.md`, `TERMS.md`), and `DESIGN.md`, the desktop app's design standards, with the canonical logo sources under `docs/design/` | Contributors, and stage agents doing interface work (via `docs.design`) | no |
| `.github/workflows/` | CI workflow definitions | GitHub Actions | no |
| `apps/desktop/` | The Electron + TypeScript desktop app. Its main process serves the loopback token bridge (`src/main/platform/token-bridge.ts`), and `src/main/github/bridge/` builds the session env that reaches it. Stage sessions push through the in-process `push` tool (`src/main/github/writes/push-branch.ts`), which creates the commits through GitHub's API so GitHub signs them | Contributors building the UI track | no |
| `apps/web/` | The hosted token service: a stateless Next.js (App Router) app that mints short-lived GitHub installation tokens and exchanges refresh tokens. No pages; two Node-runtime route handlers and their pure-logic library modules | Contributors building the token service track, Vercel | no |
| `apps/desktop/stage-prompts/` | The desktop app's own copy of the four stage agent prompts and their three docs, packaged into the app's resources; they validate artifacts through the app's `check_artifact` tool; `flows/` holds the prompts of the app's own flows (analyze, scope, release-notes) and the engineering and design templates they fill, pinned equal to `plugins/port/templates/` | The desktop app's stage and flow sessions | no |
| `apps/desktop/src/main/features/analyze/` | The analyze flow: its definition and tools, the start and status actions, and the approved-documents write that commits to a worktree branch and opens the pull request | The desktop app's Overview "Engineering standards" card | no |
| `.claude/` | This repository's own settings and port config, self-hosting the pipeline it ships | The cockpit and dispatched agents, in this checkout only | no |

## Placements that cannot move

Each of these reads as arbitrary and is not — the reason is recoverable only by reading code, or by having been present when it was decided.

### `schema/` at the repository root

Its `$id` (`schema/port.config.schema.json:3`) and the `$schema` key every adopter's config inherits (`plugins/port/templates/port.config.json:2`) are absolute `raw.githubusercontent.com/…/main/schema/…` URLs. Moving `schema/` breaks editor validation in every repository that has already run `/port:init`, silently and retroactively — nothing re-fetches the old URL to notice it 404s.

### `plugins/port/docs/PIPELINE.md`, `FORMATS.md`, `RECOVERY.md`

Every agent and skill resolves the hub as `${CLAUDE_PLUGIN_ROOT}/docs/PIPELINE.md`; its two companions resolve the same `${CLAUDE_PLUGIN_ROOT}/docs/` argument with their own filename. At the repository root all three are unreachable from an install — `${CLAUDE_PLUGIN_ROOT}` only ever points inside the plugin directory.

### `plugins/<name>/` nesting, and `.claude-plugin/marketplace.json` at the root

Both are mandated by the marketplace format, not chosen. `marketplace.json`'s `source` is `./plugins/port`; a marketplace index and its plugin directories have to sit where the format expects them, or the client's own resolution fails. The dev manifest (`plugins/.claude-plugin/marketplace.json`) sits at `plugins/` for the same reason — a marketplace's plugin `source` must resolve inside its own marketplace root, so it names `./port` rather than needing a `../` to reach back out. Its `name` must differ from the root manifest's, because there is one live source per name (#343).

### The five root toolchain files

`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.prettierrc.json` serve `apps/desktop` and `apps/web`. They are not an optimization: the Agent SDK pulls a ~327 MB per-platform binary, so a shared, content-addressable pnpm store is what stops a fresh agent worktree re-downloading it on every checkout (`CONTRIBUTING.md` → "Working on the desktop app"). A two-commit scaffold with five toolchain files at the root looks like noise; it is the workspace those two files exist to make free.

## What the tree is not

This repository is ~95% markdown prompts and zero-dependency Node scripts. The pnpm workspace, the `tsconfig`, and Prettier at the root are TypeScript signals that belong to `apps/desktop` and `apps/web`, the separate UI and token-service tracks — nothing else in the tree depends on them.

## Adding a file

- **Read by an adopter's install** → under `plugins/port/`, and it may reference only other shipped paths.
- **This repository's own tooling** → `scripts/`, `evals/`, or `docs/`.
