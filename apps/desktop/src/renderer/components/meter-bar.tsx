const FILL = { primary: 'bg-primary-text', success: 'bg-success-dot', progress: 'bg-phase-review-dot', attention: 'bg-attention-dot', danger: 'bg-danger-dot' } as const

const SIZE = { compact: 'h-1 w-14', full: 'h-1.5 w-full' } as const

export interface MeterSegment {
  readonly percent: number
  readonly fill: keyof typeof FILL
}

export function MeterBar({ segments, size = 'compact' }: { readonly segments: readonly MeterSegment[]; readonly size?: keyof typeof SIZE }) {
  return (
    <span className={`flex shrink-0 overflow-hidden rounded-full bg-border ${SIZE[size]}`}>
      {segments
        .filter((segment) => segment.percent > 0)
        .map((segment) => (
          <span key={segment.fill} aria-hidden="true" data-slot="meter-segment" data-fill={segment.fill} className={`h-full ${FILL[segment.fill]}`} style={{ width: `${String(segment.percent)}%` }} />
        ))}
    </span>
  )
}
