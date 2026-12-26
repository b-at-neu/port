import { describe, expect, it } from 'vitest'
import { appInstallView } from '@/renderer/pages/repositories/app-model'
import type { AppInstallStatus } from '@/types/token'

describe('appInstallView', () => {
  it.each([
    {
      name: 'installed',
      status: { kind: 'installed' } satisfies AppInstallStatus,
      expected: { pill: { status: 'success', label: 'Installed' }, line: null, action: null, installUrl: null, note: false, banner: null },
    },
    {
      name: 'not-installed with install URL',
      status: { kind: 'not-installed', installUrl: 'https://github.com/apps/port-app/installations/new' } satisfies AppInstallStatus,
      expected: { pill: { status: 'danger', label: 'Not installed' }, action: 'install', installUrl: 'https://github.com/apps/port-app/installations/new', note: true, banner: null },
    },
    {
      name: 'not-installed without install URL',
      status: { kind: 'not-installed', installUrl: null } satisfies AppInstallStatus,
      expected: { pill: { status: 'danger', label: 'Not installed' }, action: 'install', installUrl: null, note: true, banner: null },
    },
    {
      name: 'service-unreachable',
      status: { kind: 'service-unreachable' } satisfies AppInstallStatus,
      expected: { pill: null, line: null, action: null, installUrl: null, note: false },
    },
    {
      name: 'no-access',
      status: { kind: 'no-access' } satisfies AppInstallStatus,
      expected: { pill: { status: 'danger' }, action: null, installUrl: null, note: false, banner: null },
    },
    {
      name: 'signed-out',
      status: { kind: 'signed-out' } satisfies AppInstallStatus,
      expected: { pill: null, action: null, installUrl: null, note: false, banner: null },
    },
  ] satisfies readonly { name: string; status: AppInstallStatus; expected: object }[])('$name', ({ status, expected }) => {
    expect(appInstallView(status)).toMatchObject(expected)
  })

  it('service-unreachable shows a non-null banner and no pill', () => {
    const view = appInstallView({ kind: 'service-unreachable' })
    expect(view.pill).toBeNull()
    expect(typeof view.banner).toBe('string')
  })

  it('not-installed shows a non-null error line', () => {
    const view = appInstallView({ kind: 'not-installed', installUrl: null })
    expect(typeof view.line).toBe('string')
  })
})
