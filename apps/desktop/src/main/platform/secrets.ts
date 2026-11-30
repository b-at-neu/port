// Named secrets, encrypted with the host cipher. Only ciphertext ever reaches the file or sits in memory.
import { z } from 'zod'
import { createJsonStore, type StoreFs } from '@/main/platform/json-store'
import type { SecretCipher, SecretReadResult, SecretRefusal, SecretStore, SecretWriteResult } from '@/types/linear'

const BACKENDS = ['basic_text', 'gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6', 'unknown', 'os'] as const

const secretsSchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string(), z.object({ ciphertext: z.string(), backend: z.enum(BACKENDS), savedAt: z.string() })),
})

type SecretsFile = z.infer<typeof secretsSchema>

const COPY = {
  'plaintext-backend': "Linux is storing secrets as plain text on this system (no keyring), so port won't save the Linear key. Unlock or install a keyring such as GNOME Keyring or KWallet, or set LINEAR_API_KEY before starting port.",
  'unknown-backend': "port can't tell which keyring Linux is using, so it won't save the Linear key. Set LINEAR_API_KEY before starting port.",
  'encryption-unavailable': "This system can't encrypt secrets for port, so it won't save the Linear key. Set LINEAR_API_KEY before starting port.",
  undecryptable: "port couldn't decrypt the stored Linear key. The keyring may have changed. Remove the key and add it again.",
} as const

const refusal = (kind: SecretRefusal['kind'], message: string): SecretRefusal => ({ ok: false, kind, message })

export interface SecretStoreOptions {
  readonly fs: StoreFs
  readonly file: string
  readonly cipher: SecretCipher
  readonly now?: () => Date
}

export function createSecretStore(options: SecretStoreOptions): SecretStore {
  const { cipher, file } = options
  const store = createJsonStore<SecretsFile>({ file, version: 1, schema: secretsSchema, initial: { version: 1, entries: {} }, unreadable: 'read-only', fs: options.fs })
  let loaded: Promise<unknown> | null = null

  async function ready(): Promise<SecretRefusal | null> {
    loaded ??= store.load()
    await loaded
    const status = store.status()
    return status.kind === 'unreadable' ? refusal('store-unreadable', `${status.path} couldn't be read, so port won't use or overwrite the stored Linear key: ${status.message}`) : null
  }

  function guard(): SecretRefusal | null {
    if (!cipher.available()) return refusal('encryption-unavailable', COPY['encryption-unavailable'])
    const backend = cipher.backend()
    if (backend === 'basic_text') return refusal('plaintext-backend', COPY['plaintext-backend'])
    if (backend === 'unknown') return refusal('unknown-backend', COPY['unknown-backend'])
    return null
  }

  async function read(name: string): Promise<SecretReadResult> {
    const refused = guard() ?? (await ready())
    if (refused !== null) return refused
    const entry = store.value().entries[name]
    if (entry === undefined) return { ok: true, value: null }
    try {
      return { ok: true, value: cipher.decrypt(entry.ciphertext) }
    } catch {
      return refusal('undecryptable', COPY.undecryptable)
    }
  }

  async function write(name: string, value: string): Promise<SecretWriteResult> {
    const refused = guard() ?? (await ready())
    if (refused !== null) return refused
    let ciphertext: string
    try {
      ciphertext = cipher.encrypt(value)
    } catch {
      return refusal('encryption-unavailable', COPY['encryption-unavailable'])
    }
    const entry = { ciphertext, backend: cipher.backend(), savedAt: (options.now?.() ?? new Date()).toISOString() }
    const written = await store.update((current) => ({ ...current, entries: { ...current.entries, [name]: entry } }))
    return written.ok ? { ok: true } : refusal(written.kind === 'refused' ? 'store-unreadable' : 'io', written.message)
  }

  async function remove(name: string): Promise<SecretWriteResult> {
    const refused = await ready()
    if (refused !== null) return refused
    if (store.value().entries[name] === undefined) return { ok: true }
    const written = await store.update((current) => {
      const entries = Object.fromEntries(Object.entries(current.entries).filter(([entryName]) => entryName !== name))
      return { ...current, entries }
    })
    return written.ok ? { ok: true } : refusal(written.kind === 'refused' ? 'store-unreadable' : 'io', written.message)
  }

  return { read, canStore: guard, write, remove }
}
