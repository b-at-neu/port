import { MIGRATIONS } from '@/main/repos/config/migrations'
import { codeConfigVersion } from '@/main/repos/config/version'
import type { PortVersion } from '@/utils/repos'
import pkg from '../../package.json'
import plugin from '../../../../plugins/port/.claude-plugin/plugin.json'

export const APP_SEMVER: string = pkg.version

export const CODE_VERSION: PortVersion = codeConfigVersion(APP_SEMVER, MIGRATIONS)

export const PLUGIN_SEMVER: string = plugin.version

export const majorAbove = (version: PortVersion): PortVersion => `${Number(version.split('.')[0]) + 1}.0` as PortVersion
