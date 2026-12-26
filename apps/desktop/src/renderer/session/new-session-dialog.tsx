// The app-wide New session dialog (DESIGN §3/§4) — folder picker, optional worktree, start.
import { useState } from 'react'
import { Checkbox } from '@/renderer/components/ui/checkbox'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { useIpcQuery } from '@/renderer/data/query'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { RepositoryEntry } from '@/utils/repos'
import type { FolderEntry, FolderId } from '@/types/workspace'
import { closeNewSessionDialog, useNewSessionDialog } from '@/renderer/app/stores'
import { effectiveWorktree, initialFolderId, orderFolders, worktreeControl, worktreeHint } from '@/renderer/session/new-session-model'
import { useStartInFolder } from '@/renderer/session/actions'
import type { RenderableStartFailure } from '@/types/session'
import { NEW_SESSION_CANCEL, NEW_SESSION_CHOOSE_FOLDER, NEW_SESSION_DIALOG_TITLE, NEW_SESSION_EMPTY_LINE, NEW_SESSION_FOLDERS_FAILED, NEW_SESSION_START, NEW_SESSION_STARTING, NEW_SESSION_WORKTREE_LABEL } from '@/renderer/session/copy'

export function NewSessionDialog() {
  const { open, preselect } = useNewSessionDialog()

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeNewSessionDialog()}>
      {open ? <NewSessionDialogContent preselect={preselect} /> : null}
    </Dialog>
  )
}

function slugFor(repos: readonly RepositoryEntry[] | undefined, folder: FolderEntry): string {
  const entry = repos?.find((candidate) => candidate.id === folder.repoId)
  if (entry === undefined) return folder.name
  return 'config' in entry ? entry.config.repo : entry.displayName
}

function NewSessionDialogContent({ preselect }: { readonly preselect: Parameters<typeof initialFolderId>[1] }) {
  const folders = useIpcQuery('folders.list')
  const sessions = useIpcQuery('session.list')
  const repos = useIpcQuery('repos.list')
  const list = folders.data?.folders ?? []
  const { repos: repoFolders, recents } = orderFolders(list)

  const [userSelectedId, setSelectedId] = useState<FolderId | null>(null)
  const [userChecked, setUserChecked] = useState(false)
  const [busyOverride, setBusyOverride] = useState(false)
  const { start, pending } = useStartInFolder()
  const choose = useActionMutation('folders.choose')
  const [failure, setFailure] = useState<{ readonly title: string; readonly body: string; readonly detail: string | null } | null>(null)

  const selectedId = userSelectedId ?? initialFolderId(list, preselect)
  const selected = list.find((folder) => folder.id === selectedId) ?? null
  const control = selected !== null ? worktreeControl(selected, sessions.data ?? []) : { kind: 'free' as const }
  const checked = selected !== null ? effectiveWorktree(control, userChecked, busyOverride) : false
  const hint = selected !== null ? worktreeHint(selected) : null

  function selectFolder(id: FolderId): void {
    setSelectedId(id)
    setUserChecked(false)
    setBusyOverride(false)
    setFailure(null)
  }

  async function chooseFolder(): Promise<void> {
    const result = await choose.perform(undefined)
    if (result !== 'unreachable' && result.outcome === 'chosen') {
      void folders.refetch()
      selectFolder(result.folder.id)
    }
  }

  async function handleStart(): Promise<void> {
    if (selected === null) return
    setFailure(null)
    const outcome = await start(selected.id, checked)
    if (outcome.kind === 'started') {
      closeNewSessionDialog()
      return
    }
    setFailure(outcome.copy)
    handleFailureSideEffects(outcome.result)
  }

  function handleFailureSideEffects(result: RenderableStartFailure | null): void {
    if (result === null) return
    if (result.kind === 'folder-missing') void folders.refetch()
    if (result.kind === 'folder-busy') setBusyOverride(true)
  }

  return (
    <DialogContent data-slot="new-session-dialog">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (selected !== null && !pending) void handleStart()
        }}
      >
      <DialogHeader>
        <DialogTitle>{NEW_SESSION_DIALOG_TITLE}</DialogTitle>
      </DialogHeader>
      {folders.status === 'pending' ? (
        <Skeleton className="h-8 w-full" />
      ) : folders.status === 'error' ? (
        <ErrorBanner message={NEW_SESSION_FOLDERS_FAILED} />
      ) : list.length === 0 ? (
        <p className="text-small text-muted-foreground">{NEW_SESSION_EMPTY_LINE}</p>
      ) : (
        <Select value={selectedId ?? undefined} onValueChange={(value) => selectFolder(value as FolderId)}>
          <SelectTrigger className="min-h-8 w-full min-w-0 py-1 text-left data-[size=default]:h-auto [&>span]:min-w-0">
            <SelectValue placeholder="Choose a folder" />
          </SelectTrigger>
          <SelectContent className="max-w-(--radix-select-content-available-width)">
            {repoFolders.map((folder) => (
              <FolderOption key={folder.id} folder={folder} label={slugFor(repos.data?.ok === true ? repos.data.repositories : undefined, folder)} />
            ))}
            {recents.map((folder) => (
              <FolderOption key={folder.id} folder={folder} label={folder.name} />
            ))}
          </SelectContent>
        </Select>
      )}
      <Button type="button" variant="outline" size="small" className="self-start" onClick={() => void chooseFolder()}>
        {NEW_SESSION_CHOOSE_FOLDER}
      </Button>
      {selected !== null ? (
        <div className="flex flex-col gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <label className="flex min-w-0 items-center gap-2 text-small">
                <Checkbox checked={checked} disabled={control.kind !== 'free'} onCheckedChange={(value) => setUserChecked(value === true)} />
                {NEW_SESSION_WORKTREE_LABEL}
              </label>
            </TooltipTrigger>
            {control.kind !== 'free' ? <TooltipContent>{control.reason}</TooltipContent> : null}
          </Tooltip>
          {hint !== null && control.kind === 'free' ? <p className="pl-6 text-meta text-muted-foreground">{hint}</p> : null}
        </div>
      ) : null}
      {failure !== null ? (
        <>
          <ErrorBanner message={`${failure.title}. ${failure.body}`} />
          {failure.detail !== null ? <pre className="break-words rounded-md bg-muted p-2 font-mono text-meta whitespace-pre-wrap">{failure.detail}</pre> : null}
        </>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={closeNewSessionDialog}>
          {NEW_SESSION_CANCEL}
        </Button>
        <PrimaryButton type="submit" disabled={selected === null || pending}>
          {pending ? NEW_SESSION_STARTING : NEW_SESSION_START}
        </PrimaryButton>
      </DialogFooter>
      </form>
    </DialogContent>
  )
}

function FolderOption({ folder, label }: { readonly folder: FolderEntry; readonly label: string }) {
  return (
    <SelectItem value={folder.id} className="[&>span:last-child]:min-w-0">
      <div className="flex min-w-0 flex-col" title={folder.path}>
        <span className="truncate">{label}</span>
        <span className="truncate font-mono text-meta text-muted-foreground">{folder.path}</span>
      </div>
    </SelectItem>
  )
}
