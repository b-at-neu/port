import type { FixtureScenario } from '../../src/types/fixtures'

// The visual harness's route → capture table (#317) — exhaustive by type
// over its own `ROUTE_KEYS`, so a route added to the router fails `pnpm
// typecheck` here until it is classified. `ROUTE_KEYS` is a hand-maintained
// copy of `router/routes.ts`'s own `ROUTE_IDS` keys, never an import of it —
// `tsconfig.node.json`'s own project (`composite: true`) cannot admit a file
// outside its `include` list, and `router/routes.ts` belongs to the
// renderer's web project, not this one. `tests/unit/scripts/targets.test.ts`
// pins the two key sets against each other, both directions.
export const ROUTE_KEYS = ['board', 'repos', 'repo', 'settingsRepo', 'history', 'search', 'transcript', 'session', 'settings', 'backlog', 'releases', 'audit', 'needsYou', 'setup', 'about'] as const

// Resolved against `process.cwd()` at the point of use (`screens.spec.mts`),
// never here — this stays the bare literal. A packaged
// run writes to its own directory so it never collides with a local
// `pnpm screenshots` run's output.
export const SCREENSHOT_DIR = process.env['PORT_VISUAL_PACKAGED'] === '1' ? 'out/screenshots-packaged' : 'out/screenshots'

export const THEMES = ['light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

// A named sub-state of a capture target, with its own ready selector and
// an optional click/type (and hash) to reach it.
export interface CaptureVariant {
  readonly name: string
  readonly hash?: string
  readonly click?: string
  readonly type?: { readonly selector: string; readonly text: string }
  /** Clicked after the screenshot, to undo state the click persisted for every later capture. */
  readonly restore?: string
  readonly ready: string
}

export interface Target {
  /** The route's own hash, set via `location.hash` before waiting for
   *  `ready`. */
  readonly hash: string
  /** The element `settle` waits to be visible, with no `[data-slot="skeleton"]`
   *  left inside it, before a screenshot is taken. */
  readonly container: string
  /** A selector that only exists once the screen has actually loaded — never
   *  the container itself, which exists the instant the route mounts. */
  readonly ready: string
  /** Extra states of this same screen, each written to its own
   *  `${key}-${variant}-${theme}.png` (`screens.spec.mts`). */
  readonly variants?: readonly CaptureVariant[]
}

// Extra captures run under a non-default fixture scenario, alongside
// `SCREENSHOT_TARGETS`'s own populated-scenario set.
export interface VariantTarget {
  readonly name: string
  readonly scenario: NonDefaultScenario
  readonly target: Target
  /** A click or type applied on top of the target, for a state reached from the screen itself. */
  readonly variant?: CaptureVariant
}

type NonDefaultScenario = Exclude<FixtureScenario, 'populated'>

// The hash each scenario's launch redirect settles on, or null when it never redirects. Exhaustive, so a new
// scenario fails typecheck until it is classified.
export const SCENARIO_LANDING: Readonly<Record<NonDefaultScenario, string | null>> = {
  empty: null,
  unregistered: '#/setup',
  failing: null,
  'registry-error': '#/setup',
  'update-available': null,
  'update-downloading': null,
  'update-download-failed': null,
  'update-ready': null,
  'update-restart-pending': null,
  'update-restarting': null,
  attention: null,
  'first-run': null,
  'nothing-set-up': '#/setup',
  'app-not-installed': null,
  'service-down': null,
  'signed-out': '#/setup',
  'no-access': null,
  'older-model': null,
}

export const VARIANT_TARGETS: readonly VariantTarget[] = [
  { name: 'needs-you-empty', scenario: 'empty', target: { hash: '#/needs-you', container: '#app', ready: '[data-slot="needs-you-empty"]' } },
  { name: 'board-older-model', scenario: 'older-model', target: { hash: '#/board', container: '#app', ready: '[data-slot="older-model-banner"]' } },
  { name: 'connections-older-model', scenario: 'older-model', target: { hash: '#/settings?section=connections', container: '#app', ready: '[data-slot="settings-section"] [data-slot="older-model-banner"]' } },
  { name: 'releases-empty', scenario: 'empty', target: { hash: '#/releases', container: '#app', ready: '[data-slot="releases-empty"]' } },
  { name: 'audit-empty', scenario: 'empty', target: { hash: '#/settings?section=logs&log=audit', container: '#app', ready: '[data-slot="audit-empty"]' } },
  { name: 'incidents-empty', scenario: 'empty', target: { hash: '#/settings?section=logs&log=incidents', container: '#app', ready: '[data-slot="incidents-empty"]' } },
  { name: 'incidents-error', scenario: 'failing', target: { hash: '#/settings?section=logs&log=incidents', container: '#app', ready: "text=Couldn't read the incident log" } },
  { name: 'denials-empty', scenario: 'empty', target: { hash: '#/settings?section=logs&log=denials', container: '#app', ready: '[data-slot="denials-empty"]' } },
  { name: 'denials-error', scenario: 'failing', target: { hash: '#/settings?section=logs&log=denials', container: '#app', ready: "text=Couldn't read the denial ledger" } },
  { name: 'setup-nothing-set-up', scenario: 'nothing-set-up', target: { hash: '#/setup', container: '#app', ready: 'text=gh extension install github/gh-stack' } },
  { name: 'board-unregistered', scenario: 'unregistered', target: { hash: '#/board', container: '#app', ready: 'text=Add a repository to see its pipeline.' } },
  { name: 'backlog-unregistered', scenario: 'unregistered', target: { hash: '#/backlog', container: '#app', ready: 'text=Register a repository to see its open tickets.' } },
  { name: 'repos-unregistered', scenario: 'unregistered', target: { hash: '#/settings?section=repositories', container: '#app', ready: 'text=Add a port-managed repository to see its pipeline.' } },
  { name: 'history-empty', scenario: 'unregistered', target: { hash: '#/history', container: '#app', ready: '[data-slot="history-empty"]' } },
  { name: 'board-error', scenario: 'failing', target: { hash: '#/board', container: '#app', ready: "text=Couldn't reach GitHub" } },
  { name: 'backlog-error', scenario: 'failing', target: { hash: '#/backlog', container: '#app', ready: "text=GitHub's rate limit is used up." } },
  { name: 'history-error', scenario: 'failing', target: { hash: '#/history', container: '#app', ready: "text=Couldn't read your Claude projects directory" } },
  { name: 'repos-error', scenario: 'registry-error', target: { hash: '#/settings?section=repositories', container: '#app', ready: "text=isn't valid JSON" } },
  { name: 'update-available', scenario: 'update-available', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"]' } },
  { name: 'general-update-available', scenario: 'update-available', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-banner"][data-state="idle"]' } },
  { name: 'update-downloading', scenario: 'update-downloading', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"] [data-slot="update-download"][data-state="downloading"]' } },
  { name: 'update-download-failed', scenario: 'update-download-failed', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"] [data-slot="update-download"][data-state="failed"]' } },
  { name: 'update-ready', scenario: 'update-ready', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"] [data-slot="update-download"][data-state="ready"]' } },
  { name: 'update-restart-pending', scenario: 'update-restart-pending', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"] [data-slot="update-download"][data-state="restart-pending"]' } },
  { name: 'update-restarting', scenario: 'update-restarting', target: { hash: '#/board', container: '#app', ready: '[data-slot="update-notice"] [data-slot="update-download"][data-state="restarting"]' } },
  { name: 'general-update-downloading', scenario: 'update-downloading', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-banner"][data-state="downloading"]' } },
  { name: 'general-update-ready', scenario: 'update-ready', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-banner"][data-state="ready"]' } },
  { name: 'general-update-restarting', scenario: 'update-restarting', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-banner"][data-state="restarting"]' } },
  { name: 'general-update-error', scenario: 'failing', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-error"]' } },
  { name: 'general-update-checking', scenario: 'registry-error', target: { hash: '#/settings?section=general', container: '#app', ready: '[data-slot="update-check"][data-state="checking"]' } },
  { name: 'connections-nothing-set-up', scenario: 'nothing-set-up', target: { hash: '#/settings?section=connections', container: '#app', ready: '[data-slot="settings-section"]' } },
  { name: 'needs-you-held', scenario: 'attention', target: { hash: '#/needs-you', container: '#app', ready: 'text=its branch conflicts with the base branch' } },
  { name: 'session-permission', scenario: 'attention', target: { hash: '#/session?key=fixture-session-permission', container: '#app', ready: '[data-slot="permission-card"]' } },
  { name: 'session-permission-edit', scenario: 'attention', target: { hash: '#/session?key=fixture-session-edit-permission', container: '#app', ready: '[data-slot="permission-card"] [data-slot="permission-diff"]' } },
  { name: 'needs-you-permission', scenario: 'attention', target: { hash: '#/needs-you?repo=fixture-acme-widgets', container: '#app', ready: 'section[aria-label="Permission requests"]' } },
  { name: 'needs-you-stalled', scenario: 'attention', target: { hash: '#/needs-you', container: '#app', ready: 'text=its agent stopped responding' } },
  { name: 'needs-you-stack-unlinked', scenario: 'attention', target: { hash: '#/needs-you', container: '#app', ready: "text=the gh-stack extension isn't installed" } },
  { name: 'session-permission-protected', scenario: 'attention', target: { hash: '#/session?key=fixture-session-protected-permission', container: '#app', ready: '[data-slot="permission-card"] [data-slot="permission-reason"]' } },
  { name: 'needs-you-approval', scenario: 'attention', target: { hash: '#/needs-you', container: '#app', ready: 'section[aria-label="Edit approvals"]' } },
  { name: 'board-attention', scenario: 'attention', target: { hash: '#/board', container: '#app', ready: 'text=Normalize currency rounding' } },
  { name: 'board-linear-setup', scenario: 'attention', target: { hash: '#/board?repo=fixture-acme-gadgets', container: '#app', ready: "text=isn't set up for port" } },
  { name: 'repositories-errors', scenario: 'attention', target: { hash: '#/settings?section=repositories&repo=fixture-acme-legacy-site', container: '#app', ready: '[role="alert"]' } },
  { name: 'settings-repo-adopt', scenario: 'attention', target: { hash: '#/settings/repositories/fixture-acme-gizmos', container: '#app', ready: '[data-slot="adopt-page"] [data-slot="settings-card"]' } },
  {
    name: 'settings-repo-adopt-confirm',
    scenario: 'attention',
    target: { hash: '#/settings/repositories/fixture-acme-gizmos', container: '#app', ready: '[data-slot="adopt-page"] [data-slot="settings-card"]' },
    variant: { name: 'confirm', click: 'button:has-text("Adopt…")', ready: '[data-slot="alert-dialog-content"]' },
  },
  { name: 'settings-repo-adopt-linear', scenario: 'attention', target: { hash: '#/settings/repositories/fixture-acme-gizmos?team=GAD', container: '#app', ready: 'text=Confirming creates them.' } },
  {
    name: 'settings-repo-adopt-linear-confirm',
    scenario: 'attention',
    target: { hash: '#/settings/repositories/fixture-acme-gizmos?team=GAD', container: '#app', ready: 'text=Confirming creates them.' },
    variant: { name: 'confirm', click: 'button:has-text("Adopt…")', ready: '[data-slot="alert-dialog-content"]' },
  },
  { name: 'repositories-needs-key', scenario: 'failing', target: { hash: '#/settings?section=repositories&repo=fixture-acme-widgets', container: '#app', ready: '[data-slot="repo-entry"]' } },
  { name: 'board-held', scenario: 'attention', target: { hash: '#/board?repo=fixture-acme-sprockets', container: '#app', ready: '[data-slot="held-gate-card"]' } },
  { name: 'needs-you-repo-held', scenario: 'attention', target: { hash: '#/needs-you?repo=fixture-acme-sprockets', container: '#app', ready: '[data-slot="held-gate-card"]' } },
  { name: 'repositories-upgrade', scenario: 'attention', target: { hash: '#/settings?section=repositories&repo=fixture-acme-sprockets', container: '#app', ready: '[data-slot="repo-entry"]' } },
  {
    name: 'repositories-upgrade-confirm',
    scenario: 'attention',
    target: { hash: '#/settings?section=repositories&repo=fixture-acme-sprockets', container: '#app', ready: '[data-slot="repo-entry"]' },
    variant: { name: 'confirm', click: '#repo-fixture-acme-sprockets button:has-text("Update config")', ready: '[data-slot="alert-dialog-content"]' },
  },
  { name: 'board-app-not-installed', scenario: 'app-not-installed', target: { hash: '#/board?repo=fixture-acme-widgets', container: '#app', ready: 'text=so dispatch is paused' } },
  { name: 'repositories-app-not-installed', scenario: 'app-not-installed', target: { hash: '#/settings?section=repositories&repo=fixture-acme-widgets', container: '#app', ready: 'text=Install on GitHub' } },
  { name: 'setup-signed-out', scenario: 'signed-out', target: { hash: '#/setup', container: '#app', ready: 'text=Sign in to GitHub' } },
  { name: 'board-signed-out', scenario: 'signed-out', target: { hash: '#/board?repo=fixture-acme-widgets', container: '#app', ready: 'text=port is signed out' } },
  { name: 'board-no-access', scenario: 'no-access', target: { hash: '#/board?repo=fixture-acme-widgets', container: '#app', ready: 'text=GitHub refused access' } },
  { name: 'repositories-no-access', scenario: 'no-access', target: { hash: '#/settings?section=repositories&repo=fixture-acme-widgets', container: '#app', ready: 'text=No access' } },
  { name: 'board-service-down', scenario: 'service-down', target: { hash: '#/board?repo=fixture-acme-widgets', container: '#app', ready: 'text=Nothing runs under your own login' } },
  {
    name: 'connections-service-down',
    scenario: 'service-down',
    target: { hash: '#/settings?section=connections', container: '#app', ready: 'text=port mints a short-lived token' },
    // The click scrolls the GitHub section into view; `:hover` keeps `ready` false until it has happened.
    variant: { name: 'github', click: 'text=API rate limit', ready: '[data-slot="settings-row"]:has-text("API rate limit"):hover' },
  },
  { name: 'telemetry-notice', scenario: 'first-run', target: { hash: '#/board', container: '#app', ready: '[data-slot="telemetry-notice"]' } },
  { name: 'session-crashed', scenario: 'attention', target: { hash: '#/session?key=fixture-session-ended', container: '#app', ready: 'text=Crashed' } },
  { name: 'session-usage-reached', scenario: 'attention', target: { hash: '#/session?key=fixture-session-streaming', container: '#app', ready: '[data-slot="usage-meter"][data-status="rejected"]' } },
  { name: 'sidebar-usage-critical', scenario: 'failing', target: { hash: '#/board', container: '#app', ready: 'aside [data-slot="usage-meter"][role="meter"]' } },
  { name: 'sidebar-usage-zero', scenario: 'first-run', target: { hash: '#/board', container: '#app', ready: 'aside [data-slot="usage-meter"][role="meter"]' } },
]

const FIXTURE_SESSION_ID = 'fixture-session-streaming'

/** One target per `ROUTE_KEYS` entry — the `Readonly<Record<…>>` annotation
 *  is what makes this exhaustive: a key added to `ROUTE_KEYS` (and, via the
 *  pin above, to the real `ROUTE_IDS`) and left out here fails `pnpm
 *  typecheck` in this file, never silently falling through to "not
 *  captured". */
export const SCREENSHOT_TARGETS: Readonly<Record<(typeof ROUTE_KEYS)[number], Target>> = {
  board: {
    hash: '#/board',
    container: '#app',
    ready: '[data-slot="ticket-row"]',
    variants: [
      { name: 'detail', hash: '#/board?item=fixture-acme-widgets:38', ready: '[role="complementary"]' },
      { name: 'detail-sessions', hash: '#/board?item=fixture-acme-widgets:46', ready: '[role="complementary"]' },
      { name: 'repo-empty', hash: '#/board?repo=fixture-acme-gadgets', ready: "text=Nothing assigned to you in this repository's pipeline." },
      { name: 'repo-scoped', hash: '#/board?repo=fixture-acme-widgets', ready: 'aside [data-slot="repo-screen"][data-active="true"]' },
      { name: 'sidebar-repo-collapsed', click: 'aside [data-slot="repo-group"] button[aria-label^="Collapse "]', ready: 'aside [data-slot="repo-group"] button[aria-label^="Expand "]', restore: 'aside [data-slot="repo-group"] button[aria-label^="Expand "]' },
      { name: 'sidebar-rail', click: '[aria-label="Hide sidebar"]', ready: '[aria-label="Show sidebar"]', restore: '[aria-label="Show sidebar"]' },
      { name: 'kanban', hash: '#/board?view=board', ready: '[data-slot="ticket-card"]' },
      { name: 'kanban-detail', hash: '#/board?view=board&item=fixture-acme-widgets:38', ready: '[role="complementary"]' },
      { name: 'kanban-held-detail', hash: '#/board?view=board&item=fixture-acme-widgets:58', ready: '[data-slot="held-tag"]' },
      { name: 'stackable-held-detail', hash: '#/board?item=fixture-acme-widgets:64', ready: '[data-slot="held-tag"]' },
      { name: 'kanban-repo', hash: '#/board?view=board&repo=fixture-acme-widgets', ready: '[data-slot="ticket-card"]' },
    ],
  },
  repos: { hash: '#/repositories', container: '#app', ready: '[data-slot="repo-entry"]' },
  // `repo` is an old per-repository link; a ready repository's lands on its Repositories entry.
  repo: { hash: '#/repositories/fixture-acme-widgets', container: '#app', ready: '[data-slot="repo-entry"]' },
  settingsRepo: {
    hash: '#/settings/repositories/fixture-acme-widgets',
    container: '#app',
    ready: '[data-slot="repo-entry"]',
    variants: [
      { name: 'standards-present', hash: '#/settings?section=repositories&repo=fixture-acme-gadgets', ready: '[data-slot="repo-entry"]' },
      { name: 'labels', hash: '#/settings?section=repositories&repo=fixture-acme-gadgets', ready: '[data-slot="label-verdict"]' },
      { name: 'switch-linear', hash: '#/settings?section=repositories&repo=fixture-acme-widgets', click: 'button:has-text("Switch to Linear")', ready: '[role="dialog"]' },
      { name: 'checks-edit', hash: '#/settings?section=repositories&repo=fixture-acme-widgets', click: 'button:has-text("Edit checks")', ready: 'button:has-text("Save and open PR")' },
      { name: 'remove', hash: '#/settings?section=repositories&repo=fixture-acme-widgets', click: 'button:has-text("Remove repository")', ready: '[data-slot="alert-dialog-content"]' },
    ],
  },
  history: {
    hash: '#/history',
    container: '#app',
    ready: '[data-slot="history-group-pinned"]',
    variants: [{ name: 'archived', hash: '#/history?archived=true', ready: '[data-slot="history-group-archived"]' }],
  },
  search: {
    hash: '#/search',
    container: '#app',
    ready: 'text=port reads transcripts',
    variants: [{ name: 'results', type: { selector: 'input[placeholder^="An error"]', text: 'widgets' }, ready: 'mark' }],
  },
  transcript: { hash: `#/transcript/${FIXTURE_SESSION_ID}`, container: '#app', ready: '[data-slot="tool-call-row"]' },
  // `session:list` carries three fixture snapshots (streaming, ended,
  // starting) — the base target shows the empty state, a variant per other
  // snapshot's own `?key=`. The pending-permission state is its own
  // `VARIANT_TARGETS` entry below, in the `empty` scenario's isolated launch.
  session: {
    hash: '#/session',
    container: '#app',
    ready: '[data-slot="session-empty"]',
    variants: [
      { name: 'streaming', hash: `#/session?key=${FIXTURE_SESSION_ID}`, ready: '[data-slot="tool-call-row"]' },
      { name: 'stage', hash: '#/session?key=fixture-stage-impl-38', ready: 'aside [aria-current="page"]' },
      { name: 'stage-grouped', hash: '#/session?key=fixture-stage-impl-38', ready: '[data-slot="tool-group-row"]' },
      { name: 'ended', hash: '#/session?key=fixture-session-ended', ready: 'text=Claude Code ended the session.' },
      { name: 'starting', hash: '#/session?key=fixture-session-starting', ready: 'text=Starting' },
      { name: 'question', hash: '#/session?key=fixture-session-question', ready: '[data-slot="question-card"]' },
      { name: 'question-long', hash: '#/session?key=fixture-session-question-long', ready: '[data-slot="question-card"]' },
      { name: 'plan', hash: '#/session?key=fixture-session-plan', ready: '[data-slot="plan-card"]' },
      { name: 'plan-review', hash: '#/session?key=fixture-session-plan-review', ready: '[data-slot="plan-review-card"]' },
      { name: 'plan-review-replan', hash: '#/session?key=fixture-session-plan-review', click: '[data-slot="plan-review-card"] button:has-text("Replan with")', ready: '[data-slot="alert-dialog-content"]' },
      { name: 'documents', hash: '#/session?key=fixture-session-documents', ready: '[data-slot="documents-card"]' },
      { name: 'plugins', hash: '#/session?key=fixture-session-plugins', ready: '[data-slot="plugins-card"]' },
      { name: 'plugin-install', hash: '#/session?key=fixture-session-plugin-install', ready: '[data-slot="plugin-install-card"]' },
      { name: 'skill', hash: '#/session?key=fixture-session-skill', ready: '[data-slot="skill-card"]' },
      { name: 'wrap-up', hash: '#/session?key=fixture-session-wrap-up', ready: '[data-slot="wrap-up-card"]' },
      { name: 'reading', hash: '#/session?key=fixture-session-reading', ready: '[data-slot="reading-card"]' },
      { name: 'build-major', hash: '#/session?key=fixture-session-build-major', ready: '[data-slot="build-card"]' },
      { name: 'build-skip', hash: '#/session?key=fixture-session-build-skip', ready: '[data-slot="build-card"]' },
      { name: 'mockups', hash: '#/session?key=fixture-session-mockups', ready: '[data-slot="mockup-card"]' },
      {
        name: 'mockups-dark',
        hash: '#/session?key=fixture-session-mockups',
        click: '[data-slot="mockup-card"] [role="tab"]:has-text("Dark")',
        ready: '[data-slot="mockup-card"] [role="tab"][data-state="active"]:has-text("Dark")',
      },
      { name: 'mockups-viewer', hash: '#/session?key=fixture-session-mockups', click: '[data-slot="mockup-preview"]', ready: '[data-slot="mockup-viewer"]' },
      { name: 'proposal', hash: '#/session?key=fixture-session-proposal', ready: '[data-slot="proposal-card"]' },
      { name: 'release-notes-prompt', hash: '#/session?key=fixture-session-release-notes', ready: '[data-slot="prompt-card"]' },
      { name: 'release-notes-prompt-open', hash: '#/session?key=fixture-session-release-notes', click: '[data-slot="prompt-card"] button', ready: '[data-slot="prompt-card"] [data-state="open"]' },
      { name: 'new-session', click: '[data-slot="session-empty"] button', ready: '[data-slot="new-session-dialog"]' },
      { name: 'activity', hash: '#/session?key=fixture-stage-impl-38&pane=activity', ready: '[data-slot="activity-todos"]' },
      { name: 'activity-no-todos', hash: '#/session?key=fixture-stage-plan-44&pane=activity', ready: '[data-slot="activity-running"]' },
      { name: 'activity-task-stop', hash: `#/session?key=${FIXTURE_SESSION_ID}&pane=activity`, click: '[data-slot="activity-running"] button', ready: '[role="alertdialog"]' },
      { name: 'files', hash: `#/session?key=${FIXTURE_SESSION_ID}&pane=files`, ready: '[data-slot="files-tab"]' },
      { name: 'files-open', hash: `#/session?key=${FIXTURE_SESSION_ID}&pane=files`, click: '[data-slot="file-row"] button', ready: '[data-slot="file-row"][data-state="open"]' },
      { name: 'checks', hash: '#/session?key=fixture-stage-impl-38&pane=checks', ready: '[data-slot="check-row"][data-status="failed"]' },
      { name: 'checks-empty', hash: '#/session?key=fixture-session-ended&pane=checks', ready: '[data-slot="checks-empty"]' },
      { name: 'checks-revealed', hash: '#/session?key=fixture-stage-impl-38&pane=checks', click: 'button:has-text("Show in conversation")', ready: '[data-revealed="true"]' },
      { name: 'edit-prompt', hash: `#/session?key=${FIXTURE_SESSION_ID}`, click: '[data-slot="prompt-edit"]', ready: '[data-slot="prompt-editor"]' },
      { name: 'menu', hash: `#/session?key=${FIXTURE_SESSION_ID}`, click: '[aria-label="Session menu"]', ready: '[role="menu"]' },
      { name: 'sidebar-menu', click: 'aside [data-slot="session-row-menu"]', ready: '[role="menu"]' },
      { name: 'queued', hash: `#/session?key=${FIXTURE_SESSION_ID}`, ready: '[data-slot="queued-send"]' },
      { name: 'queued-edit', hash: `#/session?key=${FIXTURE_SESSION_ID}`, click: '[data-slot="queued-send"] button[aria-label="Edit queued message"]', ready: 'textarea[aria-label="Edit queued message text"]' },
      { name: 'composer-stop', hash: `#/session?key=${FIXTURE_SESSION_ID}`, ready: '[data-slot="composer-stop"]' },
      { name: 'controls-box', hash: `#/session?key=${FIXTURE_SESSION_ID}`, ready: '[data-slot="usage-meter"][role="meter"]' },
      { name: 'controls-stage-hover', hash: '#/session?key=fixture-stage-impl-38', click: '[data-slot="controls-model"]', ready: '[role="tooltip"]' },
    ],
  },
  settings: {
    hash: '#/settings',
    container: '#app',
    ready: '[data-slot="settings-row"]',
    variants: [
      { name: 'general', hash: '#/settings?section=general', ready: '[data-slot="update-check"][data-state="up-to-date"]' },
      { name: 'repositories', hash: '#/settings?section=repositories', ready: '[data-slot="repo-entry"]' },
      { name: 'connections', hash: '#/settings?section=connections', ready: '[data-slot="settings-row"]' },
      { name: 'usage', hash: '#/settings?section=usage', ready: '[data-slot="usage-row"]' },
      { name: 'audit', hash: '#/settings?section=logs&log=audit', ready: '[data-slot="audit-row"]' },
      { name: 'audit-selected', hash: '#/settings?section=logs&log=audit', click: '[data-slot="audit-row"]', ready: '[role="complementary"]' },
      { name: 'incidents', hash: '#/settings?section=logs&log=incidents', ready: '[data-slot="incident-group"]' },
      { name: 'incidents-selected', hash: '#/settings?section=logs&log=incidents', click: '[data-slot="incident-group"]:has-text("Stale snapshot")', ready: '[role="complementary"] li' },
      { name: 'denials', hash: '#/settings?section=logs&log=denials', ready: '[data-slot="denial-row"]' },
      { name: 'denials-selected', hash: '#/settings?section=logs&log=denials', click: '[data-slot="denial-row"]', ready: '[role="complementary"]' },
      { name: 'denials-command', hash: '#/settings?section=logs&log=denials&group=command', ready: '[data-slot="denial-shape-row"]' },
      { name: 'worktrees', hash: '#/settings?section=logs&log=worktrees', ready: '[data-slot="worktree-row"]' },
      { name: 'worktrees-selected', hash: '#/settings?section=logs&log=worktrees', click: '[data-slot="worktree-row"]:has-text("#36")', ready: '[role="complementary"]' },
      { name: 'worktrees-remove', hash: '#/settings?section=logs&log=worktrees&repo=fixture-acme-widgets', click: 'text=Remove finished', ready: '[data-slot="alert-dialog-content"]' },
      { name: 'status-popover', click: '[data-slot="status-dot"]', ready: '[data-slot="status-popover"]' },
    ],
  },
  backlog: {
    hash: '#/backlog',
    container: '#app',
    ready: '[data-slot="backlog-row"]',
    variants: [
      { name: 'epic-collapsed', click: '[data-slot="backlog-epic-toggle"]', restore: '[data-slot="backlog-epic-toggle"]', ready: '[data-slot="backlog-epic"][data-collapsed="true"]' },
      { name: 'detail', click: '[data-slot="backlog-row"][data-row-key$=":45"]', restore: '[aria-label="Close details"]', ready: '[data-slot="backlog-detail"][data-ticket="45"] [data-slot="backlog-detail-meta"]' },
      { name: 'stackable-detail', click: '[data-slot="backlog-row"][data-row-key$=":43"]', restore: '[aria-label="Close details"]', ready: '[data-slot="backlog-detail"][data-ticket="43"] [data-slot="backlog-detail-meta"]' },
      { name: 'epic-detail', click: '[data-slot="backlog-epic-row"]', restore: '[aria-label="Close details"]', ready: '[data-slot="backlog-detail"][data-ticket="41"] [data-slot="backlog-detail-meta"]' },
    ],
  },
  releases: {
    hash: '#/releases',
    container: '#app',
    ready: '[data-slot="release-row"]',
    variants: [
      { name: 'pane', click: '[data-release="fixture-acme-widgets:v0.2.0"]', ready: '[data-slot="release-issue-row"]' },
      { name: 'pane-empty', click: '[data-release="fixture-acme-widgets:v0.1.1"]', ready: '[data-slot="release-issues-empty"]' },
      { name: 'blocked', hash: '#/releases?repo=fixture-acme-gadgets', ready: '[data-slot="prepublish-blocked"]' },
    ],
  },
  // `audit` is a redirect into Settings; this capture proves an old link still lands filtered.
  audit: { hash: '#/audit?repo=fixture-acme-widgets&number=38', container: '#app', ready: '[data-slot="audit-row"]' },
  needsYou: {
    hash: '#/needs-you',
    container: '#app',
    ready: '[data-slot="needs-you-item"]',
    variants: [
      { name: 'ready-to-merge', ready: 'button:has-text("Request changes")' },
      { name: 'request-changes', click: 'button:has-text("Request changes")', ready: '[data-slot="dialog-content"]' },
    ],
  },
  setup: { hash: '#/setup', container: '#app', ready: '#app [data-step]', variants: [{ name: 'standards-line', ready: '[data-slot="standards-line"]' }] },
  about: { hash: '#/about', container: '#app', ready: '#app [data-slot="settings-row"]' },
}
