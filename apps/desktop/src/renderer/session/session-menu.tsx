// The session header's "…" menu — Rename, for an operator's own session only.
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/renderer/components/ui/dropdown-menu'
import { setRenaming } from '@/renderer/app/stores'
import type { SessionKey } from '@/types/hosting'
import { RENAME_LABEL } from '@/renderer/session/copy'

export function SessionMenu({ sessionKey }: { readonly sessionKey: SessionKey }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="small" aria-label="Session menu">
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setRenaming(sessionKey)}>{RENAME_LABEL}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
