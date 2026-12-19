// The reply of `repos.proposeChecks`. Every kind is data the renderer shows; only a rejected invoke is an error.
export type ProposeChecksResult =
  | { readonly ok: true; readonly kind: 'proposed' | 'already-proposed'; readonly number: number; readonly url: string }
  | { readonly ok: true; readonly kind: 'already-set'; readonly integration: string }
  | { readonly ok: false; readonly kind: 'stale' | 'unparseable'; readonly integration: string }
  | { readonly ok: false; readonly kind: 'invalid'; readonly message: string }
  | { readonly ok: false; readonly kind: 'failed'; readonly step: 'read' | 'commit' | 'pr'; readonly message: string }
