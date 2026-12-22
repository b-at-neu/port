export const PERMISSIONS = {
  contents: 'write',
  pull_requests: 'write',
  issues: 'write',
  workflows: 'write',
  checks: 'read',
  statuses: 'read',
  actions: 'read',
  metadata: 'read',
} as const

export type Permissions = typeof PERMISSIONS
