import { describe, it, expect } from 'vitest'
import { decideAccess } from './access.ts'
import type { RepoEntry } from './github-user.ts'

const makeRepo = (name: string, push: boolean, admin = false, owner = 'acme'): RepoEntry => ({
  name,
  full_name: `${owner}/${name}`,
  permissions: { push, admin, maintain: admin, pull: true, triage: false },
})

describe('decideAccess', () => {
  it('grants when repo is present and push is true', () => {
    const result = decideAccess({
      repos: [makeRepo('my-repo', true)],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: true })
  })

  it('refuses not_accessible when repo is absent', () => {
    const result = decideAccess({
      repos: [makeRepo('other-repo', true)],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: false, reason: 'not_accessible' })
  })

  it('refuses not_accessible when repos list is empty', () => {
    const result = decideAccess({ repos: [], owner: 'acme', name: 'my-repo' })
    expect(result).toEqual({ ok: false, reason: 'not_accessible' })
  })

  it('refuses insufficient when push is false (pull-only)', () => {
    const result = decideAccess({
      repos: [{ name: 'my-repo', full_name: 'acme/my-repo', permissions: { pull: true, push: false } }],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: false, reason: 'insufficient' })
  })

  it('refuses insufficient when push is undefined (triage role)', () => {
    const result = decideAccess({
      repos: [{ name: 'my-repo', full_name: 'acme/my-repo', permissions: { triage: true } }],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: false, reason: 'insufficient' })
  })

  it('grants when admin is true (which implies push)', () => {
    const result = decideAccess({
      repos: [makeRepo('my-repo', true, true)],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: true })
  })

  it('matches by repo name without owner prefix', () => {
    const result = decideAccess({
      repos: [makeRepo('my-repo', true)],
      owner: 'acme',
      name: 'my-repo',
    })
    expect(result).toEqual({ ok: true })
  })

  it('refuses not_accessible when name matches but owner differs (cross-owner bypass)', () => {
    // org-a/app is in the installation list; request is for org-b/app — same name, wrong owner
    const result = decideAccess({
      repos: [makeRepo('app', true, false, 'org-a')],
      owner: 'org-b',
      name: 'app',
    })
    expect(result).toEqual({ ok: false, reason: 'not_accessible' })
  })
})
