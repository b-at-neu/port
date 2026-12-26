import { z } from 'zod'

export const githubSessionSchema = z.object({
  userToken: z.string(),
  refreshToken: z.string(),
  userTokenExpiresAt: z.string(),
  refreshTokenExpiresAt: z.string(),
  login: z.string(),
  userId: z.number(),
})

export type GithubSession = z.infer<typeof githubSessionSchema>

export type IdentityStatus =
  | { readonly kind: 'signed-in'; readonly login: string }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'authorizing'; readonly userCode: string; readonly verificationUri: string; readonly expiresAt: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'failed' }

export interface DeviceFlowStart {
  readonly userCode: string
  readonly verificationUri: string
  readonly expiresAt: string
}

export interface IdentityService {
  start(): Promise<DeviceFlowStart | { readonly error: string }>
  status(): Promise<IdentityStatus>
  signOut(): Promise<void>
  identity(): string | null
  /** Returns the valid user token (silently refreshed if needed) or a typed failure. Main-only; never surfaced through IPC. */
  userToken(): Promise<{ readonly ok: true; readonly token: string } | { readonly ok: false; readonly kind: 'signed-out' | 'service-unreachable' }>
  /** Pings the token service. `true` when any HTTP response is received, `false` on network error or timeout. */
  tokenServiceReachable(): Promise<boolean>
}
