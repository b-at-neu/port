import { describe, expect, it } from 'vitest'
import { gitPushOf } from '@/main/sessions/hosting/push-guard'

describe('gitPushOf', () => {
  it.each([
    'git push',
    'git push --force-with-lease origin HEAD:refs/heads/x',
    'git -C sub push',
    'git -c core.editor=true push',
    'FOO=1 git push',
    'cd sub && git push',
    'git status; git push',
    "bash -c 'git push'",
    'git send-pack origin',
  ])('reads %s as a push', (command) => {
    expect(gitPushOf(command)).toBe(true)
  })

  it.each(['git status', 'git stash push', 'git commit -m "push"', 'gh pr comment 1 -b "git push"', 'pnpm run push'])('lets %s through', (command) => {
    expect(gitPushOf(command)).toBe(false)
  })
})
