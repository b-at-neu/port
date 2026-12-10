// The 1.7 migration: `appOnly` is gone — ownership comes from `.port/cockpit.json` — and so are the `commands.*` keys for tools the plugin now runs in place.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { Migration, UpgradeState } from '@/main/repos/config/migrations'
import { retirePluginCommands } from '@/main/repos/upgrade/retire-plugin-commands'

function retireAppOnly(state: UpgradeState): UpgradeState {
  if (!('appOnly' in state.config)) return state

  const config: Record<string, unknown> = { ...state.config }
  delete config.appOnly
  return { ...state, config, reasons: { ...state.reasons, [CONFIG_PATH]: [...(state.reasons[CONFIG_PATH] ?? []), 'remove `appOnly`; ownership comes from `.port/cockpit.json`'] } }
}

export const retireAppOnlyMigration: Migration = {
  version: '1.7',
  kind: 'additive',
  summary: 'Remove the retired appOnly setting and the commands the plugin now runs in place',
  labels: false,
  apply: (state) => ({ ok: true, state: retirePluginCommands(retireAppOnly(state)) }),
}
