// Every string the Usage data card and the first-run notice show.
import type { ConsentSetResult } from '@/types/telemetry'
import type { TELEMETRY_GROUPS } from '@/utils/telemetry/catalog'

export const TELEMETRY_TITLE = 'Usage Data'
export const TELEMETRY_SUBJECT = 'the usage data setting'

export const TELEMETRY_SWITCH_LABEL = 'Send anonymous usage data'
export const TELEMETRY_SWITCH_HELPER = 'Turning it off stops sending right away.'
export const TELEMETRY_NEVER_SENDS = 'This build never sends usage data.'
export const TELEMETRY_UNREADABLE = "Couldn't read your saved choice, so nothing is sent. Choose again to save it."

export const TELEMETRY_INFO_LABEL = 'What is sent and what is not'
export const TELEMETRY_INFO_TITLE = 'Usage data'
export const TELEMETRY_SENT_LABEL = "What's sent"
export const TELEMETRY_EVERY_EVENT = 'With every event: app version, operating system, CPU type, release channel, Electron version and a random install ID.'
export const TELEMETRY_NEVER_LABEL = 'Never sent'
export const TELEMETRY_NEVER_LIST = 'Commands, file paths, repository names, ticket text, error messages, hostnames or usernames.'

export const INSTALL_ID_LABEL = 'Install ID'
export const INSTALL_ID_NONE = 'None yet. Nothing has been sent from this install.'
export const INSTALL_ID_COPY = 'Copy install ID'
export const INSTALL_ID_COPIED = 'Install ID copied.'
export const INSTALL_ID_COPY_FAILED = "Couldn't copy the install ID."

export const PRIVACY_LINK = 'Privacy policy'
export const TERMS_LINK = 'Terms'

export const GROUP_SUMMARY: Readonly<Record<(typeof TELEMETRY_GROUPS)[number], string>> = {
  errors: 'Errors and denied commands',
  pipeline: 'Pipeline stages and agent sessions',
  lifecycle: 'App launches and quits',
  updates: 'Update checks and installs',
  adoption: 'Setup checks and adopted repositories',
  usage: 'Usage totals and budget limits, as ranges',
  features: 'Which features and screens you use',
}

export const NOTICE_TITLE = 'port sends anonymous usage data'
export const NOTICE_BODY =
  'To find errors and see which versions and platforms are in use, port sends anonymous events such as errors, denied commands, pipeline stages and which features run, along with your app version and operating system. It never sends commands, file paths, repository names, ticket text, error messages or anything that identifies you.'
export const NOTICE_HELPER = 'You can change this any time in Settings → General.'
export const NOTICE_TURN_OFF = 'Turn off'
export const NOTICE_KEEP_ON = 'Keep on'

export const CONSENT_SAVING = 'Saving your choice…'

type ToastSpec = { readonly tone: 'success' | 'error'; readonly title: string; readonly description: null; readonly action: null; readonly cancel: null }

function toast(tone: ToastSpec['tone'], title: string): ToastSpec {
  return { tone, title, description: null, action: null, cancel: null }
}

/** The result toast for a notice answer. */
export function noticeToast(enabled: boolean, result: ConsentSetResult): ToastSpec {
  if (result.ok) return toast('success', enabled ? 'Usage data stays on. You can turn it off in Settings.' : 'Usage data is off.')
  return toast('error', enabled ? "Couldn't save your choice. port will ask again next launch." : result.message)
}

/** The result toast for the Settings switch. */
export function switchToast(result: ConsentSetResult): ToastSpec | null {
  return result.ok ? null : toast('error', result.message)
}
