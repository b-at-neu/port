// A data region's four states from its dependencies; pass a React `key` when a query key changes so the deadline restarts.
import type { ReactNode } from 'react'
import { PageStates } from '@/renderer/components/page'
import { pageStateOf } from '@/renderer/components/readiness'
import type { Dependency } from '@/renderer/components/readiness'
import { useReadiness } from '@/renderer/components/use-readiness'
import type { ScreenBodyVariant } from '@/renderer/components/screen'

interface ReadinessStatesProps {
  readonly variant?: ScreenBodyVariant
  readonly deps: readonly Dependency[]
  readonly retries: readonly (() => unknown)[]
  readonly isEmpty: boolean
  readonly loading?: ReactNode
  readonly empty: ReactNode
  readonly children: ReactNode
}

export function ReadinessStates({ variant, deps, retries, isEmpty, loading, empty, children }: ReadinessStatesProps) {
  const { readiness, retry } = useReadiness(deps, retries)
  const state = pageStateOf(readiness, isEmpty)
  const errorMessage = readiness.kind === 'error' || readiness.kind === 'timeout' ? readiness.reason : ''
  return (
    <PageStates variant={variant} state={state} loading={loading} errorMessage={errorMessage} onRetry={retry} empty={empty}>
      {children}
    </PageStates>
  )
}
