// The 1.6 migration: `release.postPublishHook` is gone, so the key and the permission rules that ran its command go with it.
import { CONFIG_PATH } from '@/main/repos/config/paths'
import type { Migration } from '@/main/repos/config/migrations'
import { isRecord } from '@/utils/guards'

function apply(state: Parameters<Migration['apply']>[0]): ReturnType<Migration['apply']> {
  const release = state.config.release
  if (!isRecord(release) || !('postPublishHook' in release)) return { ok: true, state }

  const command = release.postPublishHook
  const config: Record<string, unknown> = { ...state.config }
  const remaining: Record<string, unknown> = { ...release }
  delete remaining.postPublishHook
  if (Object.keys(remaining).length > 0) config.release = remaining
  else delete config.release

  const allow = config.extraAllow
  if (typeof command === 'string' && Array.isArray(allow)) {
    const retired = [`Bash(${command})`, `Bash(${command} *)`]
    config.extraAllow = allow.filter((rule) => !retired.includes(rule as string))
  }

  return { ok: true, state: { ...state, config, reasons: { ...state.reasons, [CONFIG_PATH]: [...(state.reasons[CONFIG_PATH] ?? []), 'remove `release.postPublishHook`'] } } }
}

export const retirePostPublishHookMigration: Migration = {
  version: '1.6',
  kind: 'additive',
  summary: 'Remove the retired post-publish hook setting',
  labels: false,
  apply,
}
