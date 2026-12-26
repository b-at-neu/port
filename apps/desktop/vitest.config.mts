import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// The pure pipeline modules; each file must reach 90% branch coverage on its own.
const GATED = [
  'src/main/pipeline/transitions.ts',
  'src/main/pipeline/moves.ts',
  'src/main/pipeline/runs.ts',
  'src/main/pipeline/state/display.ts',
  'src/utils/pipeline/plan-model.ts',
  'src/utils/pipeline/stages.ts',
  'src/utils/pipeline/stackability.ts',
  'src/utils/pipeline/stuck.ts',
  'src/main/pipeline/tick/**',
  'src/main/pipeline/board/reconcile.ts',
  'src/main/pipeline/handback.ts',
  'src/main/pipeline/denials/model.ts',
  'src/utils/stage/handback-text.ts',
  'src/main/github/budget-ledger.ts',
  'src/main/features/worktrees/classify.ts',
  'src/main/sessions/hosting/plan-usage-aggregate.ts',
]

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '#app-route': fileURLToPath(new URL('./src/main/platform/route.ts', import.meta.url))
    }
  },
  define: { __PORT_BUILD_COMMIT__: 'null', __PORT_RELEASE_BUILD__: 'true', __PORT_RELEASE_REPO__: JSON.stringify('octo/port'), __PORT_E2E__: 'false', __PORT_TELEMETRY_KEY__: 'null', __PORT_GITHUB_CLIENT_ID__: 'null', __PORT_TOKEN_SERVICE_URL__: 'null' },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/scenarios/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary'],
      thresholds: { perFile: true, ...Object.fromEntries(GATED.map((glob) => [glob, { branches: 90 }])) }
    }
  }
})
