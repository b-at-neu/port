export interface Config {
  appId: string
  appPrivateKey: string
  clientId: string
  clientSecret: string
  posthogAuditKey: string
  posthogHost: string
}

const REQUIRED = [
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'POSTHOG_AUDIT_KEY',
  'POSTHOG_HOST',
] as const

export function getConfig(): Config {
  for (const name of REQUIRED) {
    if (!process.env[name]) throw new Error(`service misconfigured: ${name} is not set`)
  }
  return {
    appId: process.env['GITHUB_APP_ID']!,
    appPrivateKey: process.env['GITHUB_APP_PRIVATE_KEY']!,
    clientId: process.env['GITHUB_CLIENT_ID']!,
    clientSecret: process.env['GITHUB_CLIENT_SECRET']!,
    posthogAuditKey: process.env['POSTHOG_AUDIT_KEY']!,
    posthogHost: process.env['POSTHOG_HOST']!,
  }
}
