// The Linear API key form in a dialog, opened by the entry's "Add key" banner.
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { LinearKeySection } from '@/renderer/pages/repositories/linear-key-section'
import { ADD_KEY_TITLE } from '@/renderer/pages/repositories/tickets-copy'

export function LinearKeyDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-slot="linear-key-dialog">
        <DialogHeader>
          <DialogTitle>{ADD_KEY_TITLE}</DialogTitle>
        </DialogHeader>
        {open ? <LinearKeySection /> : null}
      </DialogContent>
    </Dialog>
  )
}
