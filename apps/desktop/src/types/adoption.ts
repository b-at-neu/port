// What an adoption builder returns. Types only: the builders live in src/main/repos/adopt/.

/** How a built file differs from the repository's current one. */
export type FileChange = 'create' | 'edit' | 'none'

/** A built file with a one-line summary for the confirm dialog, or the reason it could not be built. */
export type FileBuild =
  | { readonly ok: true; readonly path: string; readonly content: string; readonly change: FileChange; readonly summary: string }
  | { readonly ok: false; readonly path: string; readonly reason: string }

/** The settings merge also reports how many permission rules it added and how many of the repository's own it kept. */
export type SettingsBuild =
  | { readonly ok: true; readonly path: string; readonly content: string; readonly change: FileChange; readonly summary: string; readonly added: number; readonly kept: number }
  | { readonly ok: false; readonly path: string; readonly reason: string }
