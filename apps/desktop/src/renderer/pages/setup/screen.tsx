// The Set up port screen — the shared checklist inside the first-run form page. Checks never re-run on their own; every re-check is a button.
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { Page } from '@/renderer/components/page'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { SetupChecklist } from '@/renderer/components/setup-checklist'
import { useSetup } from '@/renderer/actions/use-setup'
import { FINISH_STEPS_FIRST, OPEN_BOARD, SETUP_INTRO, SETUP_STANDARDS_LINE, SETUP_TITLE, SETUP_UNREACHABLE, SKIP_FOR_NOW } from '@/renderer/lib/setup-copy'

export function SetupScreen() {
  const navigate = useNavigate()
  const setup = useSetup()
  const openBoard = () => void navigate({ to: ROUTE_IDS.board, search: { repo: setup.firstReady?.id ?? null } })

  return (
    <Page variant="form" header={<ScreenHeader>{SETUP_TITLE}</ScreenHeader>}>
      <p className="text-small text-foreground-secondary">{SETUP_INTRO}</p>
      {setup.anyErrored ? <ErrorBanner message={SETUP_UNREACHABLE} /> : null}
      <div className="flex flex-col">
        <SetupChecklist setup={setup} />
      </div>
      <p data-slot="standards-line" className="text-small text-muted-foreground">
        {SETUP_STANDARDS_LINE}
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {setup.model.complete ? (
          <Button onClick={openBoard}>{OPEN_BOARD}</Button>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="inline-flex w-fit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <Button disabled tabIndex={-1}>
                  {OPEN_BOARD}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{FINISH_STEPS_FIRST}</TooltipContent>
          </Tooltip>
        )}
        <Button variant="ghost" onClick={openBoard}>
          {SKIP_FOR_NOW}
        </Button>
      </div>
    </Page>
  )
}
