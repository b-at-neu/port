// Flow: an operator upgrades signed out, signs in, then installs the App. Nothing runs or reads in between.
import { expect, test } from '@playwright/test'
import { assertNoDisallowedCalls, launchE2EApp } from './harness/app.mjs'
import type { Call, E2EApp } from './harness/app.mjs'
import { sandboxState } from './fake/state.mjs'

// A forced refresh goes through the spawned fakes, which a slow runner can stretch past the 5s default.
const SETTLE_MS = 30_000

let harness: E2EApp

const githubRequests = (calls: readonly Call[]): readonly Call[] => calls.filter((call) => call.command === 'gh' && call.args[0] === 'e2e-http')

async function goTo(hash: string): Promise<void> {
  await harness.page.evaluate((next) => {
    window.location.hash = next
  }, hash)
}

test.beforeEach(async () => {
  harness = await launchE2EApp({ state: sandboxState({ viewer: 'octocat', repo: 'acme/widgets' }) })
})

test.afterEach(async ({}) => {
  assertNoDisallowedCalls(await harness.calls())
  await harness.close()
})

test('stays paused until the operator signs in and installs the App', async () => {
  test.setTimeout(180_000)
  await harness.page.getByRole('button', { name: /^Stopped$/ }).first().click()
  await harness.page.getByRole('menuitem', { name: 'Run' }).click()
  await expect(harness.page.getByRole('button', { name: /^Running$/ }).first()).toBeVisible({ timeout: SETTLE_MS })

  await harness.update((state) => {
    state.auth.signedIn = false
    state.issues = [{ number: 7, title: 'Queued while signed out', labels: ['port'] }]
  })
  let before = (await harness.calls()).length
  await harness.relaunch({ stayOnSetup: true })
  await expect(harness.page.getByRole('button', { name: 'Sign in to GitHub' })).toBeVisible({ timeout: SETTLE_MS })

  await harness.page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(harness.page.getByText('port is signed out, so dispatch is paused').first()).toBeVisible({ timeout: SETTLE_MS })
  expect(githubRequests((await harness.calls()).slice(before))).toEqual([])
  assertNoDisallowedCalls((await harness.calls()).slice(before))

  await harness.update((state) => {
    state.auth.signedIn = true
    state.auth.installed = false
  })
  before = (await harness.calls()).length
  await harness.relaunch()
  await expect(harness.page.getByText('Needs app').first()).toBeVisible({ timeout: SETTLE_MS })
  expect(githubRequests((await harness.calls()).slice(before))).toEqual([])

  // Held for the operator, so installing the App launches nothing.
  await harness.update((state) => {
    state.issues = [{ number: 8, title: 'Waiting on the operator', labels: ['port', 'needs you'] }]
    state.auth.installed = true
  })
  await goTo('#/settings?section=repositories')
  await harness.page.getByRole('button', { name: 'Check again' }).first().click()
  await expect(harness.page.getByText('Needs app')).toHaveCount(0, { timeout: SETTLE_MS })
  await goTo('#/board?view=board')
  await expect(harness.page.getByText('Waiting on the operator').first()).toBeVisible({ timeout: SETTLE_MS })
})
