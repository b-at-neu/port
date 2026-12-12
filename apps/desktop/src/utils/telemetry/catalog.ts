import { z } from 'zod'
import { PHASE_KEYS } from '@/types/board'
import { STAGE_AGENTS } from '@/utils/pipeline/ticket'
import {
  ACTION_NAME,
  COST_BUCKETS,
  COUNT_BUCKETS,
  DENIAL_RULES,
  DURATION_BUCKETS,
  ERROR_CLASSES,
  FRAME,
  KNOWN_BINARIES,
  SCREENS,
  SEMVER,
  TOKEN_BUCKETS,
  TOOLS,
  bucket,
  commonPropertiesSchema,
  count,
  flag,
  id,
  oneOf,
  oneOfOrOther,
  version,
} from '@/utils/telemetry/properties'

export const TELEMETRY_GROUPS = [
  'errors',
  'pipeline',
  'lifecycle',
  'updates',
  'adoption',
  'usage',
  'features',
] as const

export const DASHBOARDS = ['health', 'pipeline', 'adoption', 'usage', 'cost'] as const

type Group = (typeof TELEMETRY_GROUPS)[number]
type Dashboard = (typeof DASHBOARDS)[number]

function event<S extends z.ZodRawShape>(
  group: Group,
  dashboards: readonly [Dashboard, ...Dashboard[]],
  own: S,
) {
  return {
    group,
    dashboards,
    properties: z.strictObject({ ...commonPropertiesSchema.shape, ...own }),
  }
}

const stage = oneOf(STAGE_AGENTS)
const duration = bucket(DURATION_BUCKETS)
const sessionKind = oneOf(['stage', 'flow', 'interactive'])
const toVersion = version(SEMVER)

const toolVersion = () => version(SEMVER).nullable()
const toolVersions = () => ({ claude_version: toolVersion(), gh_version: toolVersion(), git_version: toolVersion(), plugin_version: toolVersion() })

const countBucket = bucket(COUNT_BUCKETS)
const costBucket = bucket(COST_BUCKETS)
const tokenBucket = bucket(TOKEN_BUCKETS)

type PhaseKey = (typeof PHASE_KEYS)[number]
type StageAgent = (typeof STAGE_AGENTS)[number]

type SnapshotShape = {
  repositories: typeof countBucket
  sessions_last_day: typeof countBucket
} & { [P in PhaseKey as `tickets_${P}`]: typeof countBucket } & {
  [A in StageAgent as `cost_${A}`]: typeof costBucket
} & { [A in StageAgent as `tokens_${A}`]: typeof tokenBucket }

function snapshotShape(): SnapshotShape {
  const shape: Record<string, z.ZodType> = {
    repositories: countBucket,
    sessions_last_day: countBucket,
  }
  for (const phase of PHASE_KEYS) shape[`tickets_${phase}`] = countBucket
  for (const agent of STAGE_AGENTS) {
    shape[`cost_${agent}`] = costBucket
    shape[`tokens_${agent}`] = tokenBucket
  }
  return shape as SnapshotShape
}

export const CATALOG = {
  app_error: event('errors', ['health'], {
    area: oneOf(['main', 'renderer']),
    source: oneOf(['uncaught_exception', 'unhandled_rejection', 'window_error', 'error_boundary']),
    error_class: oneOfOrOther(ERROR_CLASSES),
    fingerprint: id(/^[0-9a-f]{16}$/),
    top_frame: id(FRAME).nullable(),
  }),
  command_denied: event('errors', ['health'], {
    binary: oneOfOrOther(KNOWN_BINARIES),
    rule: oneOfOrOther(DENIAL_RULES),
    tool: oneOfOrOther(TOOLS),
    stage,
  }),
  stage_started: event('pipeline', ['pipeline'], { stage, review_cycle: count() }),
  stage_finished: event('pipeline', ['pipeline'], {
    stage,
    outcome: oneOf(['handed_back', 'questions', 'blocked', 'no_handback', 'failed']),
    duration,
    review_cycle: count(),
  }),
  stage_interrupted: event('pipeline', ['pipeline'], {
    stage,
    reason: oneOf([
      'user_stopped',
      'app_quit',
      'crash_recovery',
      'budget_gate',
      'network',
      'superseded',
    ]),
    duration,
  }),
  session_started: event('pipeline', ['usage'], { kind: sessionKind }),
  session_ended: event('pipeline', ['usage'], {
    kind: sessionKind,
    outcome: oneOf(['completed', 'failed', 'interrupted']),
    duration,
  }),
  app_launched: event('lifecycle', ['adoption'], {
    previous_app_version: toVersion.nullable(),
    ...toolVersions(),
  }),
  app_quit: event('lifecycle', ['adoption'], { uptime: duration }),
  first_launch: event('lifecycle', ['adoption'], {}),
  update_checked: event('updates', ['health'], {
    trigger: oneOf(['startup', 'scheduled', 'manual']),
  }),
  update_available: event('updates', ['adoption'], { to_version: toVersion }),
  update_downloaded: event('updates', ['adoption'], { to_version: toVersion }),
  update_installed: event('updates', ['adoption'], { to_version: toVersion }),
  update_failed: event('updates', ['health'], {
    phase: oneOf(['check', 'download', 'install']),
    reason: oneOfOrOther(['network', 'signature', 'disk_space', 'permission', 'not_found', 'timeout', 'rate_limited', 'malformed', 'incomplete', 'no_asset']),
  }),
  repository_adopted: event('adoption', ['adoption'], { tracker: oneOf(['github', 'linear']) }),
  preflight_finished: event('adoption', ['adoption'], {
    check: oneOf(['claude', 'gh', 'git', 'plugin']),
    passed: flag(),
    reason: oneOfOrOther(['ok', 'missing', 'outdated', 'unauthenticated', 'error']),
    ...toolVersions(),
  }),
  usage_snapshot: event('usage', ['usage', 'cost'], snapshotShape()),
  repository_snapshot: event('usage', ['usage'], {
    tracker: oneOf(['github', 'linear']),
    branches: oneOf(['single', 'two']),
    approval_gate: flag(),
    module_release: flag(),
    module_scope: flag(),
    compatibility: oneOf(['ready', 'upgrade-available', 'upgrade-required', 'update-port']).nullable(),
  }),
  budget_gate_hit: event('usage', ['cost'], {
    gate: oneOfOrOther(['session_window', 'ticket_budget', 'daily_budget', 'review_cycle_cap']),
  }),
  feature_used: event('features', ['usage'], {
    action: id(ACTION_NAME),
    kind: oneOf(['query', 'mutation']),
    ok: flag(),
  }),
  screen_viewed: event('features', ['usage'], { screen: oneOf(SCREENS) }),
} as const

export type EventName = keyof typeof CATALOG

export type EventProps<E extends EventName> = z.infer<(typeof CATALOG)[E]['properties']>

export const EVENT_NAMES = Object.keys(CATALOG) as EventName[]
