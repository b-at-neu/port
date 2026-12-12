// Pure rules for the Overview tab's engineering standards card: what to say about the documents and what the button does.
import { formatAgoSince } from '@/renderer/lib/time'
import type { AnalyzeStatusReply } from '@/types/analyze'

type OkStatus = Extract<AnalyzeStatusReply, { readonly ok: true }>

export interface StandardsView {
  readonly summary: string
  readonly action: 'analyze' | 're-analyze' | 'open-session'
  readonly design: string | null
}

export function standardsView(status: OkStatus, now: Date): StandardsView {
  const { engineering, design } = status
  const designLine = design.state === 'present' ? `Design: ${design.path ?? ''}` : null
  if (status.running !== null) return { summary: 'An analysis is running.', action: 'open-session', design: designLine }
  if (engineering.state === 'present') {
    const age = engineering.updatedAt === null ? '' : ` · updated ${formatAgoSince(engineering.updatedAt, now)}`
    return { summary: `Engineering: ${engineering.path ?? ''}${age}`, action: 're-analyze', design: designLine }
  }
  if (engineering.state === 'missing') return { summary: `${engineering.path ?? ''} is configured but isn't on the integration branch.`, action: 'analyze', design: designLine }
  return { summary: 'No engineering standards yet.', action: 'analyze', design: designLine }
}
