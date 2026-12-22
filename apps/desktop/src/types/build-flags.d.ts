// Compiled in by electron.vite.config.mts: `true` only in a build that bundles fixture data (`development`, `fixtures`, `smoke`).
declare const __PORT_FIXTURES__: boolean

// Compiled in by electron.vite.config.mts: `true` only in the `--mode e2e` build, which routes every command and GitHub request to the fake.
declare const __PORT_E2E__: boolean

// Compiled in by electron.vite.config.mts's `--mode smoke` define; `false` in every other build.
declare const __PORT_PACKAGED_FIXTURES__: boolean

// Compiled in by electron.vite.config.mts's buildCommit(); null when git was unavailable at build time.
declare const __PORT_BUILD_COMMIT__: string | null

// Compiled in by electron.vite.config.mts's releaseBuild(): `true` only for a clean tree at the `v<version>` tag, `false` otherwise.
declare const __PORT_RELEASE_BUILD__: boolean

// Compiled in by electron.vite.config.mts's telemetryKey(): the PostHog project key, only in a `production` build with PORT_POSTHOG_KEY set; null otherwise.
declare const __PORT_TELEMETRY_KEY__: string | null

// Compiled in by electron.vite.config.mts from the root .claude/port.config.json `repo`: the `owner/name` whose releases the update check reads.
declare const __PORT_RELEASE_REPO__: string

// Compiled in by electron.vite.config.mts from PORT_GITHUB_CLIENT_ID: the port GitHub App's public client ID; null when unset.
declare const __PORT_GITHUB_CLIENT_ID__: string | null

// Compiled in by electron.vite.config.mts from PORT_TOKEN_SERVICE_URL: the token-service base URL; null when unset (falls back to production).
declare const __PORT_TOKEN_SERVICE_URL__: string | null
