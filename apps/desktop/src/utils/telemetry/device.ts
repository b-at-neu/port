import { commonPropertiesSchema } from '@/utils/telemetry/properties'
import type { DeviceProperties } from '@/types/telemetry'

const OS_FAMILY: Readonly<Record<string, string>> = { darwin: 'macos', win32: 'windows', linux: 'linux' }
const NUMERIC_VERSION = /^\d+(\.\d+){1,3}/

const deviceSchema = commonPropertiesSchema.omit({ install_id: true })

export interface HostFacts {
  readonly appVersion: string
  readonly platform: string
  readonly systemVersion: string
  readonly arch: string
  readonly electronVersion: string
  readonly releaseBuild: boolean
}

/** The common properties a host can fill, or `null` when any is unknown — an unknown host sends nothing. */
export function deviceProperties(host: HostFacts): DeviceProperties | null {
  const osFamily = OS_FAMILY[host.platform]
  const osVersion = NUMERIC_VERSION.exec(host.systemVersion)?.[0]
  if (osFamily === undefined || osVersion === undefined) return null
  const parsed = deviceSchema.safeParse({
    app_version: host.appVersion,
    os_family: osFamily,
    os_version: osVersion,
    cpu_arch: host.arch,
    channel: host.releaseBuild ? 'release' : 'dev',
    electron_version: host.electronVersion,
  })
  return parsed.success ? parsed.data : null
}
