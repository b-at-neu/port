// Flow: collapse a Backlog section and keep it collapsed across a reload.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { assertNoDisallowedCalls, launchE2EApp } from './harness/app.mjs'
import type { E2EApp } from './harness/app.mjs'
import { sandboxState } from './fake/state.mjs'

let harness: E2EApp

// The bare route is redirected to the first ready repository, so the screen is always repo-scoped.
async function openBacklog(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = '#/backlog'
  })
}

test.beforeEach(async () => {
  harness = await launchE2EApp({
    state: sandboxState({
      viewer: 'octocat',
      repo: 'acme/widgets',
      issues: [
        { number: 101, title: 'Fix the thing', labels: [] },
        { number: 102, title: 'Tidy the other thing', labels: [] },
        { number: 103, title: 'Ship the follow-up', labels: [] },
      ],
    }),
  })
})

test.afterEach(async ({}) => {
  assertNoDisallowedCalls(await harness.calls())
  await harness.close()
})

test('collapses a section and keeps it collapsed after a reload', async () => {
  const { page } = harness
  await openBacklog(page)

  const widgets = page.locator('[data-slot="backlog-group"][data-repo="acme/widgets"]')
  await expect(widgets.locator('[data-slot="backlog-row"]')).toHaveCount(3, { timeout: 15_000 })

  await widgets.getByRole('button', { name: 'Collapse acme/widgets' }).click()
  await expect(widgets.locator('[data-slot="backlog-row"]')).toHaveCount(0)
  await expect(widgets.getByRole('button', { name: 'Expand acme/widgets' })).toContainText('acme/widgets · 3')

  await harness.relaunch()
  const relaunched = harness.page
  await openBacklog(relaunched)
  const widgetsAfter = relaunched.locator('[data-slot="backlog-group"][data-repo="acme/widgets"]')
  await expect(widgetsAfter).toHaveAttribute('data-collapsed', 'true')
  await expect(widgetsAfter.locator('[data-slot="backlog-row"]')).toHaveCount(0)
})
