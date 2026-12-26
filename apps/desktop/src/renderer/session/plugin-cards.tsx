// The recommend_plugins and install_plugin cards: the operator reviews the recommended plugins, then approves each declaration.
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { CardFrame } from '@/renderer/session/card-frame'
import {
  ANALYZE_CARD_SENDING,
  PLUGINS_CONTINUE,
  PLUGINS_EMPTY,
  PLUGINS_HEADING,
  PLUGINS_SEARCHED_LABELS,
  PLUGINS_SKIP,
  PLUGIN_INSTALL_CONFIRM,
  PLUGIN_INSTALL_DECLINE,
  PLUGIN_INSTALL_HEADING,
  pluginInstallEffect,
  pluginSourceLabel,
  pluginSurface,
  pluginTokens,
} from '@/renderer/session/analyze-copy'
import type { PluginPick, RecommendPluginsInput } from '@/types/analyze'

interface DecisionProps {
  readonly sending: boolean
  readonly error: string | null
  readonly onApprove: () => void
  readonly onDecline: () => void
}

function PickSummary({ pick }: { readonly pick: PluginPick }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="font-mono text-small font-medium">{pick.id}</p>
      <p className="text-small">{pick.why}</p>
      <p className="text-meta text-muted-foreground">
        {pluginSurface(pick)} · {pluginTokens(pick)}
      </p>
      {pick.provenance !== null ? (
        <p className="text-meta text-muted-foreground">
          {pick.provenance.repository} · {pick.provenance.owner} · {pick.provenance.maintained}
        </p>
      ) : null}
    </div>
  )
}

export function PluginsCard({ input, sending, error, onApprove, onDecline }: DecisionProps & { readonly input: RecommendPluginsInput }) {
  return (
    <CardFrame
      slot="plugins-card"
      heading={PLUGINS_HEADING}
      error={error}
      actions={
        <>
          <Button variant="outline" size="small" disabled={sending} onClick={onDecline}>
            {PLUGINS_SKIP}
          </Button>
          <PrimaryButton size="small" disabled={sending} onClick={onApprove}>
            {sending ? ANALYZE_CARD_SENDING : PLUGINS_CONTINUE}
          </PrimaryButton>
        </>
      }
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-meta text-muted-foreground">
        {(Object.keys(PLUGINS_SEARCHED_LABELS) as (keyof typeof PLUGINS_SEARCHED_LABELS)[]).map((key) => (
          <div key={key} className="contents">
            <dt className="font-medium">{PLUGINS_SEARCHED_LABELS[key]}</dt>
            <dd>{input.search[key]}</dd>
          </div>
        ))}
      </dl>
      {input.plugins.length === 0 ? <p className="text-small text-muted-foreground">{PLUGINS_EMPTY}</p> : input.plugins.map((pick) => <PickSummary key={pick.id} pick={pick} />)}
    </CardFrame>
  )
}

export function PluginInstallCard({ pick, sending, error, onApprove, onDecline }: DecisionProps & { readonly pick: PluginPick }) {
  const pickSource = pick.tier === 'web' ? pluginSourceLabel(pick.source) : null
  return (
    <CardFrame
      slot="plugin-install-card"
      heading={PLUGIN_INSTALL_HEADING}
      error={error}
      actions={
        <>
          <Button variant="outline" size="small" disabled={sending} onClick={onDecline}>
            {PLUGIN_INSTALL_DECLINE}
          </Button>
          <PrimaryButton size="small" disabled={sending} onClick={onApprove}>
            {sending ? ANALYZE_CARD_SENDING : PLUGIN_INSTALL_CONFIRM}
          </PrimaryButton>
        </>
      }
    >
      <PickSummary pick={pick} />
      {pickSource !== null ? <p className="font-mono text-meta">{pickSource}</p> : null}
      <p className="text-meta text-muted-foreground">{pluginInstallEffect(pick)}</p>
    </CardFrame>
  )
}
