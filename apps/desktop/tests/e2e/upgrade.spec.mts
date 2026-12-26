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

// Held for the operator, so nothing launches. Seeded from the start: the board reads only tickets the store already tracks.
const HELD = { number: 8, title: 'Waiting on the operator', labels: ['port', 'needs you'], assignees: ['octocat'] }

test.beforeEach(async () => {
  harness = await launchE2EApp({ state: sandboxState({ viewer: 'octocat', repo: 'acme/widgets', issues: [HELD] }) })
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

  // A new title, so the last assertion can only pass on a read made after the install.
  await harness.update((state) => {
    state.issues = [{ ...HELD, title: 'Read after the install' }]
    state.auth.installed = true
  })
  await goTo('#/settings?section=repositories')
  await harness.page.getByRole('button', { name: 'Check again' }).first().click()
  await expect(harness.page.getByText('Needs app')).toHaveCount(0, { timeout: SETTLE_MS })
  await goTo('#/board?view=board')
  await expect(harness.page.getByText('Read after the install').first()).toBeVisible({ timeout: SETTLE_MS })
})
