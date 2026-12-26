// Renderer-safe contract for the footer's gh status dot; no import here may reach a Node builtin.

// A binary-presence signal: `present` when `gh --version` exits 0, `missing` when the binary is not found, `unknown` for any other failure.
export type GhStatus =
  | { readonly kind: 'present'; readonly checkedAt: string; readonly version: string | null }
  | { readonly kind: 'missing'; readonly checkedAt: string }
  | { readonly kind: 'unknown'; readonly message: string; readonly checkedAt: string }

// Whether `gh stack link` is available; never thrown. `gh-missing` means gh itself is not installed.
export type GhStackExtension =
  | { readonly kind: 'installed'; readonly checkedAt: string }
  | { readonly kind: 'missing'; readonly checkedAt: string }
  | { readonly kind: 'gh-missing'; readonly checkedAt: string }
  | { readonly kind: 'unknown'; readonly message: string; readonly checkedAt: string }
