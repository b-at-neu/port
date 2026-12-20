// The Set up port checklist, shared by the setup screen and Settings → Connections.
import { Circle, CircleCheck, Loader2 } from 'lucide-react'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SettingsRow } from '@/renderer/components/settings-section'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { PENDING_LABEL, ADD_REPOSITORY, CHECK_AGAIN, GH_LOGIN_COMMAND, GH_STACK_INSTALL_COMMAND, INSTALL_GUIDE_LABEL, INSTALL_GUIDE_URL, PROBE_UNREACHABLE, STEP_DONE_LABEL, STEP_LABEL, TEST_SIGN_IN, blockedLabel } from '@/renderer/lib/setup-copy'
import type { ChecklistStep } from '@/renderer/lib/setup-model'
import type { useSetup } from '@/renderer/actions/use-setup'

type Setup = ReturnType<typeof useSetup>

function StepAction({ step, setup }: { readonly step: ChecklistStep; readonly setup: Setup }) {
  const { loading, pending } = setup
  if (step.done) return <span className="text-small text-muted-foreground">{STEP_DONE_LABEL}</span>
  if (step.blockedBy.length > 0) return <span className="text-small text-muted-foreground">{blockedLabel(step.blockedBy)}</span>
  switch (step.id) {
    case 'claude-install':
    case 'gh-install':
      if (loading.claude && step.id === 'claude-install') return <Skeleton className="h-6 w-24" />
      if (loading.gh && step.id === 'gh-install') return <Skeleton className="h-6 w-24" />
      return (
        <Button variant="secondary" size="small" asChild>
          <a href={INSTALL_GUIDE_URL[step.id]} target="_blank" rel="noreferrer">
            {INSTALL_GUIDE_LABEL}
          </a>
        </Button>
      )
    case 'claude-sign-in':
      return (
        <Button variant="secondary" size="small" disabled={pending.probe} onClick={() => void setup.testSignIn()}>
          {pending.probe ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending.probe ? PENDING_LABEL.test : TEST_SIGN_IN}
        </Button>
      )
    case 'gh-sign-in':
      return (
        <>
          <code className="font-mono text-small text-foreground-secondary">{GH_LOGIN_COMMAND}</code>
          <Button variant="secondary" size="small" disabled={pending.gh} onClick={setup.recheckGh}>
            {pending.gh ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending.gh ? PENDING_LABEL['check-again'] : CHECK_AGAIN}
          </Button>
        </>
      )
    case 'gh-stack':
      return (
        <>
          <code className="font-mono text-small text-foreground-secondary">{GH_STACK_INSTALL_COMMAND}</code>
          <Button variant="secondary" size="small" disabled={pending.stack} onClick={setup.recheckStack}>
            {pending.stack ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending.stack ? PENDING_LABEL['check-again'] : CHECK_AGAIN}
          </Button>
        </>
      )
    case 'repo':
      return (
        <Button variant="secondary" size="small" disabled={pending.add} onClick={() => void setup.addRepository()}>
          {pending.add ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending.add ? PENDING_LABEL['add-repository'] : ADD_REPOSITORY}
        </Button>
      )
  }
}

export function SetupChecklist({ setup }: { readonly setup: Setup }) {
  return (
    <>
      {setup.model.steps.map((step) => (
        <SettingsRow
          key={step.id}
          label={
            <span data-step data-done={step.done} className="flex items-center gap-2">
              {step.done ? <CircleCheck aria-hidden="true" className="size-4 text-success" /> : <Circle aria-hidden="true" className="size-4 text-muted-foreground" />}
              {STEP_LABEL[step.id]}
            </span>
          }
        >
          <StepAction step={step} setup={setup} />
        </SettingsRow>
      ))}
      {setup.model.claudeApiKeyNote !== null ? <p className="py-2 text-small text-muted-foreground">{setup.model.claudeApiKeyNote}</p> : null}
      {setup.probeError ? <ErrorBanner message={PROBE_UNREACHABLE} /> : null}
      {setup.repoError !== null ? <ErrorBanner message={setup.repoError} /> : null}
    </>
  )
}
