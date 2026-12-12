import { describe, expect, it } from 'vitest'
import { CATALOG } from '@/utils/telemetry/catalog'
import { denialProps } from '@/utils/telemetry/denial'

describe('denialProps', () => {
  it.each([
    ['git status', 'git', 'not_allowlisted'],
    ['/usr/bin/curl x', 'curl', 'not_allowlisted'],
    ['C:\\Tools\\RG.EXE foo', 'other', 'not_allowlisted'],
    ['rsync -a', 'other', 'not_allowlisted'],
    ['ls | head', 'ls', 'compound_command'],
    ['FOO=1 pnpm test', 'pnpm', 'env_prefix'],
    ['', 'other', 'not_allowlisted'],
  ])('classifies Bash %j as %s / %s', (command, binary, rule) => {
    expect(denialProps('Bash', { command }, 'impl')).toEqual({ binary, rule, tool: 'Bash', stage: 'impl' })
  })

  it('reports other tools with no binary, and unknown tools as other', () => {
    expect(denialProps('Edit', { file_path: '/x' }, 'plan')).toMatchObject({ tool: 'Edit', binary: 'other' })
    expect(denialProps('MultiEdit', {}, 'plan').tool).toBe('other')
  })

  it('always yields exactly the catalog keys', () => {
    const own = Object.keys(CATALOG.command_denied.properties.shape).filter((k) => ['binary', 'rule', 'tool', 'stage'].includes(k))
    expect(Object.keys(denialProps('Bash', { command: 'git x' }, 'review')).sort()).toEqual(own.sort())
  })
})
