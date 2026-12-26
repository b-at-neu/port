export const FIXTURE_SCENARIOS = ['populated', 'empty', 'unregistered', 'failing', 'registry-error', 'update-available', 'update-downloading', 'update-download-failed', 'update-ready', 'update-restart-pending', 'update-restarting', 'attention', 'first-run', 'nothing-set-up', 'app-not-installed', 'service-down', 'signed-out', 'no-access', 'older-model'] as const

export type FixtureScenario = (typeof FIXTURE_SCENARIOS)[number]

// Lives here, import-free, because the Playwright harness loads it without the `@/` alias.
export const FIXTURE_ENV = { flag: 'PORT_FIXTURES', userData: 'PORT_FIXTURES_USER_DATA', scenario: 'PORT_FIXTURES_SCENARIO' } as const
