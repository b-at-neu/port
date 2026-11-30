import { safeStorage } from 'electron'
import type { SecretBackend, SecretCipher } from '@/types/linear'

const NAMED: readonly SecretBackend[] = ['basic_text', 'gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']

function backend(): SecretBackend {
  if (process.platform !== 'linux') return 'os'
  const selected = safeStorage.getSelectedStorageBackend() as string
  return NAMED.find((name) => name === selected) ?? 'unknown'
}

export const electronCipher: SecretCipher = {
  available: () => safeStorage.isEncryptionAvailable(),
  backend,
  encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
  decrypt: (base64) => safeStorage.decryptString(Buffer.from(base64, 'base64')),
}
