// The scope flow: turns a feature or bug description into one ticket or an epic with sub-tickets, written only after the operator approves the proposal.
import type { FlowDefinition } from '@/main/features/flow/definitions'
import { scopeTools } from '@/main/features/flow/scope/tools'
import { linearKeyStatus } from '@/main/linear/credential'

export const scopeDefinition: FlowDefinition = {
  name: 'scope',
  label: 'Scope',
  target: 'main',
  concurrent: true,
  writePaths: [],
  tools: (ctx, run) => scopeTools(ctx, run.entry),
  available: async (ctx, entry) => {
    if (!entry.config.modules.scope) return { kind: 'hidden' }
    if (entry.config.tracker === 'linear' && (await linearKeyStatus(ctx)).source === null) return { kind: 'disabled', reason: 'linear-key' }
    return { kind: 'ready' }
  },
}
