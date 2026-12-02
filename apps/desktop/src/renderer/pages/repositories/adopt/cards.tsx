// The adopt page's four cards. Each field is a controlled input over the page's draft.
import type { ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Switch } from '@/renderer/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { IconButton } from '@/renderer/components/icon-button'
import { InfoTip } from '@/renderer/components/info-tip'
import { SettingsCard } from '@/renderer/components/settings-card'
import { WIDE_CARD } from '@/renderer/lib/layout'
import type { AdoptDraft, BranchSetup, FormProblems, Tracker } from '@/renderer/pages/repositories/adopt/model'
import { withSetup } from '@/renderer/pages/repositories/adopt/model'
import {
  ADD_CHECK,
  BLANK_CHECK,
  CARD_TITLES,
  FIELD_LABELS,
  FIELD_TIPS,
  INSTALL_PLACEHOLDER,
  NO_RELEASE_BRANCH,
  NO_RELEASE_WITHOUT_BRANCH,
  PROBLEM_COPY,
  REMOVE_CHECK,
  SETUP_OPTIONS,
  TRACKER_OPTIONS,
} from '@/renderer/pages/repositories/adopt/copy'
import { LinearFields } from '@/renderer/pages/repositories/adopt/linear-fields'
import type { RepoId } from '@/utils/repos'

interface CardsProps {
  readonly draft: AdoptDraft
  readonly problems: FormProblems
  readonly checkRows: readonly number[]
  readonly repo: string | null
  readonly repoId: RepoId
  readonly team: string | null
  readonly keyResolves: boolean
  readonly onChange: (next: AdoptDraft) => void
}

type ModuleName = keyof AdoptDraft['modules']

interface FieldProps {
  readonly field: keyof typeof FIELD_LABELS
  readonly id: string
  readonly children: ReactNode
}

function Field({ field, id, children }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <InfoTip label={FIELD_LABELS[field]} tip={FIELD_TIPS[field]} htmlFor={id} />
      {children}
    </div>
  )
}

function Problem({ id, message }: { readonly id: string; readonly message: string | undefined }) {
  return message === undefined ? null : (
    <p id={id} className="text-meta text-danger-pill-foreground">
      {message}
    </p>
  )
}

function BranchField({ field, id, value, problem, disabled, onChange }: { readonly field: 'integration' | 'production'; readonly id: string; readonly value: string; readonly problem: string | undefined; readonly disabled?: boolean; readonly onChange: (value: string) => void }) {
  const input = <Input id={id} value={value} disabled={disabled} aria-invalid={problem !== undefined} aria-describedby={problem === undefined ? undefined : `${id}-problem`} onChange={(event) => onChange(event.target.value)} className="font-mono" />
  return (
    <Field field={field} id={id}>
      {disabled === true ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span>{input}</span>
          </TooltipTrigger>
          <TooltipContent>{NO_RELEASE_BRANCH}</TooltipContent>
        </Tooltip>
      ) : (
        input
      )}
      <Problem id={`${id}-problem`} message={problem} />
    </Field>
  )
}

export function BranchesCard({ draft, problems, onChange }: CardsProps) {
  const oneBranch = draft.setup === 'one'
  return (
    <SettingsCard title={CARD_TITLES.branches} className={WIDE_CARD}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field field="setup" id="adopt-setup">
          <Select value={draft.setup} onValueChange={(value) => onChange(withSetup(draft, value as BranchSetup))}>
            <SelectTrigger id="adopt-setup" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="two">{SETUP_OPTIONS.two}</SelectItem>
              <SelectItem value="one">{SETUP_OPTIONS.one}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <BranchField field="integration" id="adopt-integration" value={draft.integration} problem={problems.integration === undefined ? undefined : PROBLEM_COPY[problems.integration]} onChange={(integration) => onChange({ ...draft, integration })} />
        <BranchField field="production" id="adopt-production" value={draft.production} disabled={oneBranch} problem={problems.production === undefined ? undefined : PROBLEM_COPY[problems.production]} onChange={(production) => onChange({ ...draft, production })} />
      </div>
    </SettingsCard>
  )
}

function FeatureRow({ module, draft, onChange }: { readonly module: ModuleName; readonly draft: AdoptDraft; readonly onChange: (next: AdoptDraft) => void }) {
  const locked = module === 'release' && draft.setup === 'one'
  const id = `adopt-${module}`
  const row = (
    <div className="flex items-center justify-between gap-2">
      <InfoTip label={FIELD_LABELS[module]} tip={FIELD_TIPS[module]} htmlFor={id} />
      <Switch id={id} checked={draft.modules[module]} disabled={locked} onCheckedChange={(on) => onChange({ ...draft, modules: { ...draft.modules, [module]: on } })} />
    </div>
  )
  if (!locked) return row
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div>{row}</div>
      </TooltipTrigger>
      <TooltipContent>{NO_RELEASE_WITHOUT_BRANCH}</TooltipContent>
    </Tooltip>
  )
}

export function FeaturesCard({ draft, onChange }: CardsProps) {
  return (
    <SettingsCard title={CARD_TITLES.features}>
      <FeatureRow module="approvalGate" draft={draft} onChange={onChange} />
      <FeatureRow module="release" draft={draft} onChange={onChange} />
      <FeatureRow module="scope" draft={draft} onChange={onChange} />
    </SettingsCard>
  )
}

export function TicketsCard({ draft, repo, repoId, team, keyResolves, onChange }: CardsProps) {
  return (
    <SettingsCard title={CARD_TITLES.tickets}>
      <Field field="tracker" id="adopt-tracker">
        <Select value={draft.tracker} onValueChange={(value) => onChange({ ...draft, tracker: value as Tracker })}>
          <SelectTrigger id="adopt-tracker" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="github">{TRACKER_OPTIONS.github}</SelectItem>
            <SelectItem value="linear">{TRACKER_OPTIONS.linear}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div className="flex flex-col gap-1">
        <InfoTip label={FIELD_LABELS.repository} tip={FIELD_TIPS.repository} />
        <p className="font-mono text-small text-foreground">{repo ?? '—'}</p>
      </div>
      {draft.tracker === 'linear' ? <LinearFields repoId={repoId} team={team} keyResolves={keyResolves} onTeamChange={(next) => onChange({ ...draft, team: next })} /> : null}
    </SettingsCard>
  )
}

export function CommandsCard({ draft, problems, checkRows, onChange }: CardsProps) {
  function setCheck(index: number, value: string): void {
    onChange({ ...draft, checks: draft.checks.map((check, at) => (at === index ? value : check)) })
  }
  return (
    <SettingsCard title={CARD_TITLES.commands} className={WIDE_CARD}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field field="install" id="adopt-install">
          <Input id="adopt-install" value={draft.install} placeholder={INSTALL_PLACEHOLDER} onChange={(event) => onChange({ ...draft, install: event.target.value })} className="font-mono" />
        </Field>
        <div className="flex min-w-0 flex-col gap-1">
          <InfoTip label={FIELD_LABELS.checks} tip={FIELD_TIPS.checks} />
          {draft.checks.map((check, index) => {
            const invalid = checkRows.includes(index)
            const id = `adopt-check-${String(index)}`
            return (
              <div key={index} className="flex flex-col gap-1">
                <div className="flex items-center gap-1">
                  <Input id={id} aria-label={`${FIELD_LABELS.checks} ${String(index + 1)}`} value={check} aria-invalid={invalid} aria-describedby={invalid ? `${id}-problem` : undefined} onChange={(event) => setCheck(index, event.target.value)} className="font-mono" />
                  <IconButton label={REMOVE_CHECK} onClick={() => onChange({ ...draft, checks: draft.checks.filter((_, at) => at !== index) })}>
                    <Trash2 aria-hidden="true" className="size-4" />
                  </IconButton>
                </div>
                {invalid ? <Problem id={`${id}-problem`} message={problems.checks === undefined ? BLANK_CHECK : PROBLEM_COPY[problems.checks]} /> : null}
              </div>
            )
          })}
          <Button variant="ghost" size="small" className="self-start" onClick={() => onChange({ ...draft, checks: [...draft.checks, ''] })}>
            <Plus aria-hidden="true" />
            {ADD_CHECK}
          </Button>
        </div>
      </div>
    </SettingsCard>
  )
}
