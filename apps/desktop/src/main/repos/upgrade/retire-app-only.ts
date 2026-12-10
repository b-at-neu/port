// The 1.7 migration: `appOnly` is gone — ownership comes from `.port/cockpit.json`, so the key goes with it.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { Migration } from '@/main/repos/config/migrations'

function apply(state: Parameters<Migration['apply']>[0]): ReturnType<Migration['apply']> {
  if (!('appOnly' in state.config)) return { ok: true, state }

  const config: Record<string, unknown> = { ...state.config }
  delete config.appOnly
  return { ok: true, state: { ...state, config, reasons: { ...state.reasons, [CONFIG_PATH]: [...(state.reasons[CONFIG_PATH] ?? []), 'remove `appOnly`; ownership comes from `.port/cockpit.json`'] } } }
}

export const retireAppOnlyMigration: Migration = {
  version: '1.7',
  kind: 'additive',
  summary: 'Remove the retired appOnly setting',
  labels: false,
  apply,
}
