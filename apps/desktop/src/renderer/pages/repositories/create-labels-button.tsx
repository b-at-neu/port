// The Overview tab's "Create missing labels" button, shown when the config's labels are partly or wholly absent on GitHub.
import { Loader2 } from 'lucide-react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { Button } from '@/renderer/components/ui/button'
import { CREATE_LABELS_BUTTON, CREATE_LABELS_CANCEL, CREATE_LABELS_CONFIRM, CREATE_LABELS_DESCRIPTION, CREATING_LABELS, createLabelsTitle } from '@/renderer/pages/repositories/copy'
import { createLabelsToast } from '@/renderer/pages/repositories/model'
import type { RepoId } from '@/utils/repos'

interface CreateLabelsButtonProps {
  readonly repoId: RepoId
  readonly repoName: string
  readonly missing: number
  /** Re-reads GitHub once the labels exist, so the rows and verdict catch up. */
  readonly onCreated: () => void
}

export function CreateLabelsButton({ repoId, repoName, missing, onCreated }: CreateLabelsButtonProps) {
  const create = useActionMutation('repos.createLabels', {
    confirm: () => ({ title: createLabelsTitle(missing, repoName), description: CREATE_LABELS_DESCRIPTION, confirmLabel: CREATE_LABELS_CONFIRM, cancelLabel: CREATE_LABELS_CANCEL, tone: 'default' }),
    toast: { pending: CREATING_LABELS, result: (result) => createLabelsToast(repoName, result) },
    onResult: () => onCreated(),
  })
  return (
    <div>
      <Button size="small" onClick={() => create.request({ repoId })} disabled={create.pending}>
        {create.pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
        {CREATE_LABELS_BUTTON}
      </Button>
      {create.confirmDialog}
    </div>
  )
}
