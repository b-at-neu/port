import { TRACKER_ALLOW, TRACKER_COMMAND } from '@/main/repos/adopt/assets'
import { SCHEMA_ID, validateConfig } from '@/main/repos/config/schema'
import type { FileBuild } from '@/types/adoption'
import type { AdoptForm } from '@/utils/adoption'

export const CONFIG_PATH = '.claude/port.config.json'

/** Optional sections are left out when empty, and anything the form does not ask about takes its default. */
export function buildConfig(form: AdoptForm, portVersion: string): FileBuild {
  const { integration, production } = form
  if (production !== null && production === integration) {
    return { ok: false, path: CONFIG_PATH, reason: `\`branches.integration\` and \`branches.production\` are both \`${integration}\`. Pick a different release branch, or use one branch.` }
  }
  const config = {
    $schema: SCHEMA_ID,
    portVersion,
    tracker: form.tracker,
    repo: form.repo,
    ...(form.tracker === 'linear' && form.ticketPrefix !== null ? { ticketPrefix: form.ticketPrefix } : {}),
    branches: { integration, production },
    commands: {
      ...(form.bootstrap.length > 0 ? { bootstrap: form.bootstrap } : {}),
      ...(form.checks.length > 0 ? { checks: form.checks } : {}),
      tracker: TRACKER_COMMAND,
    },
    modules: form.modules,
    appOnly: true,
    extraAllow: [TRACKER_ALLOW],
  }
  const { violations } = validateConfig(config)
  if (violations.length > 0) {
    return { ok: false, path: CONFIG_PATH, reason: `The config wouldn't validate: ${violations.map((violation) => `${violation.path} ${violation.message}`).join('; ')}` }
  }
  const tracker = form.tracker === 'linear' ? `Linear issues (\`${form.ticketPrefix ?? ''}\`)` : 'GitHub issues'
  const branches = production === null ? `one branch (\`${integration}\`)` : `\`${integration}\` → \`${production}\``
  return {
    ok: true,
    path: CONFIG_PATH,
    content: `${JSON.stringify(config, null, 2)}\n`,
    change: 'create',
    summary: `Create \`${CONFIG_PATH}\` for port ${portVersion}: ${tracker}, ${branches}`,
  }
}
