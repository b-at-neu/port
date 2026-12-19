import { describe, expect, it } from 'vitest'
import { BUCKET_TONE, groupRows, stageLabel } from '@/renderer/pages/settings/incidents/model'
import { INCIDENT_BUCKETS } from '@/types/incidents'
import type { IncidentGroup } from '@/types/incidents'

const AT = '2026-01-01T00:00:00.000Z'

function group(items: readonly [string, number][], droppedItems = 0): IncidentGroup {
  return {
    signature: 'escalation:needsHuman:cycle-cap',
    bucket: 'escalation',
    stage: 'needsHuman',
    condition: 'cycle-cap',
    count: 2,
    firstAt: AT,
    lastAt: AT,
    items: items.map(([repo, number]) => ({ repo, kind: 'pull-request', number })),
    droppedItems,
  }
}

describe('BUCKET_TONE', () => {
  it.each(INCIDENT_BUCKETS)('%s', (bucket) => {
    expect(BUCKET_TONE[bucket]).toBe(bucket === 'escalation' || bucket === 'launch-failed' ? 'danger' : 'idle')
  })
})

describe('groupRows', () => {
  it.each([
    { name: 'one repository', items: [['acme/widgets', 1]] as [string, number][], repo: 'widgets' },
    { name: 'several repositories', items: [['acme/widgets', 1], ['acme/gadgets', 2]] as [string, number][], repo: '2 repositories' },
  ])('repo for $name', ({ items, repo }) => {
    expect(groupRows([group(items)])[0]?.repo).toBe(repo)
  })

  it.each([
    { name: 'two tickets', items: [['a/b', 1], ['a/b', 2]] as [string, number][], dropped: 0, short: '#1 #2' },
    { name: 'a third ticket', items: [['a/b', 1], ['a/b', 2], ['a/b', 3]] as [string, number][], dropped: 0, short: '#1 #2 +1' },
    { name: 'dropped tickets', items: [['a/b', 1], ['a/b', 2]] as [string, number][], dropped: 4, short: '#1 #2 +4' },
    { name: 'a third and dropped', items: [['a/b', 1], ['a/b', 2], ['a/b', 3]] as [string, number][], dropped: 2, short: '#1 #2 +3' },
  ])('ticketsShort for $name', ({ items, dropped, short }) => {
    expect(groupRows([group(items, dropped)])[0]?.ticketsShort).toBe(short)
  })
})

describe('stageLabel', () => {
  it.each([
    { stage: 'impl', label: 'Implement' },
    { stage: 'needsHuman', label: 'Needs you' },
    { stage: 'blocked', label: 'Blocked' },
    { stage: 'stack', label: 'Stack' },
    { stage: 'something-else', label: 'something-else' },
  ])('$stage', ({ stage, label }) => {
    expect(stageLabel(stage)).toBe(label)
  })
})
