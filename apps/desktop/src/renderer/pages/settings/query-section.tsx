// A Settings section over one query: it renders loading, error (with Try again) and empty, and the caller supplies only the ready view.
import type { ReactNode } from 'react'
import { queryDependency } from '@/renderer/components/readiness'
import type { Dependency } from '@/renderer/components/readiness'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { SettingsSection } from '@/renderer/components/settings-section'
import { Skeleton } from '@/renderer/components/ui/skeleton'

interface QuerySectionProps<D> {
  readonly title: string
  readonly query: { readonly data: D | undefined; readonly status: 'pending' | 'error' | 'success'; readonly refetch: () => unknown }
  readonly errorMessage: string
  readonly loading?: ReactNode
  readonly isEmpty?: (data: D) => boolean
  readonly empty?: ReactNode
  readonly description?: string
  readonly actions?: ReactNode
  readonly className?: string
  readonly footer?: ReactNode
  readonly waitFor?: readonly Dependency[]
  readonly onRetry?: () => void
  readonly children: (data: D) => ReactNode
}

export function QuerySection<D>({ title, query, errorMessage, loading, isEmpty, empty, description, actions, className, footer, waitFor, onRetry, children }: QuerySectionProps<D>) {
  return (
    <SettingsSection title={title} description={description} actions={actions} className={className}>
      <ReadinessStates
        deps={[queryDependency(query, () => errorMessage), ...(waitFor ?? [])]}
        retries={[query.refetch, ...(onRetry === undefined ? [] : [onRetry])]}
        isEmpty={query.data !== undefined && isEmpty !== undefined && isEmpty(query.data)}
        loading={loading ?? <Skeleton className="h-9 w-full" />}
        empty={empty}
      >
        {query.data !== undefined ? children(query.data) : null}
      </ReadinessStates>
      {footer}
    </SettingsSection>
  )
}
