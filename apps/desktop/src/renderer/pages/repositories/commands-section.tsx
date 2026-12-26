// Commands & Docs: the install commands and checks, read-only, with an inline editor that proposes a new `commands.checks` as a config PR.
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { CheckRows } from '@/renderer/components/check-rows'
import { checkLabel, CHECKS_NOTE, FIX_CAPTION, RUN_CAPTION } from '@/renderer/components/check-rows-copy'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ConfigValue } from '@/renderer/pages/repositories/config-value'
import {
  CANCEL,
  checksConfirmDescription,
  checksConfirmTitle,
  EDIT_CHECKS,
  INSTALL,
  installLabel,
  NO_CHECKS,
  NO_FIX,
  NOTHING_TO_INSTALL,
  NOT_SET,
  OPEN_CONFIG_PR_CONFIRM,
  ROW_LABEL,
  SAVE_BLANK_RUN,
  SAVE_CHECKS,
  SAVE_UNCHANGED,
  SECTION_TITLE,
} from '@/renderer/pages/repositories/copy'
import { checksSave, closesChecksEditor, proposeChecksToast, startChecksEdit } from '@/renderer/pages/repositories/model'
import type { ChecksEdit } from '@/renderer/pages/repositories/model'
import { StandardsRow } from '@/renderer/pages/repositories/standards-row'
import { OPENING_PR } from '@/renderer/pages/repositories/tickets-copy'
import type { CheckEntry, RepoId, ResolvedRepoConfig } from '@/utils/repos'

function openUrl(url: string): void {
  window.open(url, '_blank')
}

function Caption({ children }: { readonly children: string }) {
  return <span className="text-xs font-medium text-muted-foreground">{children}</span>
}

function CheckValueRow({ index, check }: { readonly index: number; readonly check: CheckEntry }) {
  return (
    <SettingsRow label={checkLabel(index + 1)}>
      <div className="flex max-w-md flex-wrap items-center justify-end gap-2">
        <Caption>{RUN_CAPTION}</Caption>
        <ConfigValue value={check.run} mono />
        <Caption>{FIX_CAPTION}</Caption>
        <ConfigValue value={check.fix ?? NO_FIX} mono={check.fix !== null} />
      </div>
    </SettingsRow>
  )
}

function InstallRows({ bootstrap }: { readonly bootstrap: readonly string[] }) {
  if (bootstrap.length === 0) {
    return (
      <SettingsRow label={INSTALL}>
        <ConfigValue value={NOTHING_TO_INSTALL} />
      </SettingsRow>
    )
  }
  return (
    <>
      {bootstrap.map((command, index) => (
        <SettingsRow key={command} label={index === 0 ? INSTALL : installLabel(index + 1)}>
          <ConfigValue value={command} mono />
        </SettingsRow>
      ))}
    </>
  )
}

interface CommandsSectionProps {
  readonly config: ResolvedRepoConfig
  readonly repoId: RepoId
}

export function CommandsSection({ config, repoId }: CommandsSectionProps) {
  const checks = config.checks ?? []
  const [edit, setEdit] = useState<ChecksEdit | null>(null)
  const propose = useActionMutation('repos.proposeChecks', {
    confirm: () => ({ title: checksConfirmTitle(config.repo), description: checksConfirmDescription(config.branches.integration), confirmLabel: OPEN_CONFIG_PR_CONFIRM, tone: 'default' }),
    toast: { pending: OPENING_PR, result: (result) => proposeChecksToast(config.repo, result, openUrl) },
    onResult: (result) => {
      if (closesChecksEditor(result)) setEdit(null)
    },
  })
  const save = edit === null ? null : checksSave(edit)
  const blockedReason = save?.blocked === 'blank-run' ? SAVE_BLANK_RUN : save?.blocked === 'unchanged' ? SAVE_UNCHANGED : null

  const actions =
    edit === null || save === null ? (
      <Button variant="outline" size="small" onClick={() => setEdit(startChecksEdit(checks))}>
        {EDIT_CHECKS}
      </Button>
    ) : (
      <>
        <Button variant="ghost" size="small" disabled={propose.pending} onClick={() => setEdit(null)}>
          {CANCEL}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={blockedReason === null ? undefined : 0}>
              <Button size="small" disabled={blockedReason !== null || propose.pending} onClick={() => propose.request({ repoId, from: [...edit.from], to: [...save.to] })}>
                {propose.pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                {SAVE_CHECKS}
              </Button>
            </span>
          </TooltipTrigger>
          {blockedReason === null ? null : <TooltipContent>{blockedReason}</TooltipContent>}
        </Tooltip>
      </>
    )

  return (
    <SettingsSection title={SECTION_TITLE.commands} actions={actions}>
      <InstallRows bootstrap={config.bootstrap ?? []} />
      {edit === null || save === null ? (
        <>
          <p className="py-2 text-small text-muted-foreground">{CHECKS_NOTE}</p>
          {checks.length === 0 ? (
            <SettingsRow label={ROW_LABEL.checks}>
              <ConfigValue value={NO_CHECKS} />
            </SettingsRow>
          ) : (
            checks.map((check, index) => <CheckValueRow key={`${check.run}-${String(index)}`} index={index} check={check} />)
          )}
        </>
      ) : (
        <CheckRows checks={edit.draft} invalidRows={save.invalidRows} onChange={(draft) => setEdit({ ...edit, draft })} />
      )}
      <StandardsRow repoId={repoId} />
      <SettingsRow label={ROW_LABEL.design}>
        <ConfigValue value={config.docs?.design ?? NOT_SET} mono={config.docs?.design != null} />
      </SettingsRow>
      {propose.confirmDialog}
    </SettingsSection>
  )
}
