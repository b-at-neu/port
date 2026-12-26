// The one gate around the four repository screens: a held repository's page shows dimmed and read-only under a card that names the cause.
import { useLocation, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { heldScreenOf } from '@/renderer/app/held-gate-model'
import type { HeldScreen } from '@/renderer/app/held-gate-model'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { Button } from '@/renderer/components/ui/button'
import { useIpcQuery } from '@/renderer/data/query'
import { cn } from '@/renderer/lib/utils'
import { heldGateCopy } from '@/renderer/pages/repositories/version-copy'
import type { RepoId } from '@/utils/repos'

function focusOnMount(element: HTMLElement | null): void {
  element?.focus()
}

function HeldCard({ held }: { readonly held: HeldScreen }) {
  const navigate = useNavigate()
  const copy = heldGateCopy(held.cause, held.compatibility, held.name)
  function review(): void {
    if (held.cause === 'update-port') void navigate({ to: ROUTE_IDS.settings, search: { section: 'general' } })
    else void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories', repo: held.repoId } })
  }
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div ref={focusOnMount} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="held-gate-title" data-slot="held-gate-card" className="pointer-events-auto flex outline-none max-h-full w-full max-w-md flex-col overflow-y-auto wrap-anywhere gap-3 rounded-lg border border-border bg-card p-5 shadow-lg">
        <h2 id="held-gate-title" className="text-heading font-medium text-foreground">
          {copy.title}
        </h2>
        <p className="text-body text-foreground-secondary">{copy.body}</p>
        <div className="flex flex-wrap justify-end">
          <Button onClick={review}>
            {copy.button}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function HeldGate({ children }: { readonly children: ReactNode }) {
  const location = useLocation()
  const repos = useIpcQuery('repos.list')
  const searchRepo = (location.search as { readonly repo?: RepoId | null }).repo
  const held = repos.data?.ok === true ? heldScreenOf(location.pathname, searchRepo, repos.data.repositories) : null
  return (
    <>
      <div data-slot="held-gate" inert={held !== null} aria-hidden={held !== null ? true : undefined} className={cn('flex min-h-0 flex-1 flex-col', held !== null && 'opacity-50')}>
        {children}
      </div>
      {held === null ? null : <HeldCard held={held} />}
    </>
  )
}
