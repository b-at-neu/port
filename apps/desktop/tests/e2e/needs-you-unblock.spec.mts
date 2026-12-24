// Flow 2: needs-human label import — a port+needs-you PR seeds as held/paused on the board.
// Resume re-queues it; no gate-cleared comment is posted.
import { expect, test } from '@playwright/test'
import { assertNoDisallowedCalls, launchE2EApp } from './harness/app.mjs'
import type { E2EApp } from './harness/app.mjs'
import { sandboxState } from './fake/state.mjs'

let harness: E2EApp

test.beforeEach(async () => {
  harness = await launchE2EApp({
    state: sandboxState({
      viewer: 'octocat',
      repo: 'acme/widgets',
      pulls: [{ number: 202, title: 'Add the thing', labels: ['port', 'needs you'], assignees: ['octocat'] }],
    }),
  })
})

test.afterEach(async ({}) => {
  assertNoDisallowedCalls(await harness.calls())
  await harness.close()
})

test('resumes a needs-human PR from the board, removing the label and posting no comment', async () => {
  const { page } = harness

  // The PR seeds as held/paused — it appears on the board, not in Needs you.
  await page.evaluate(() => {
    window.location.hash = '#/board?view=board'
  })

  await page.locator('[data-slot="ticket-card"]').click()
  await expect(page.getByRole('complementary').getByText('Held by you. Resume queues it again.')).toBeVisible()

  await page.getByRole('button', { name: 'Resume' }).click()

  await expect(page.getByRole('complementary').getByText('Held by you. Resume queues it again.')).toBeHidden({ timeout: 15_000 })

  const calls = await harness.calls()
  const editIndex = calls.findIndex((call) => call.command === 'gh' && call.args[0] === 'pr' && call.args[1] === 'edit' && call.args[2] === '202')
  const commentIndex = calls.findIndex((call) => call.command === 'gh' && call.args[0] === 'pr' && call.args[1] === 'comment' && call.args[2] === '202')

  expect(commentIndex).toBe(-1)
  expect(editIndex).toBeGreaterThanOrEqual(0)

  const state = await harness.state()
  const pull = state.pulls.find((p) => p.number === 202)
  expect(pull?.labels).not.toContain('needs you')
  expect(pull?.comments ?? []).toEqual([])
})
