export declare const MOCKUP_KEY: RegExp

export declare function manifestViolation(manifest: unknown, exists: (file: string) => boolean): string | null

export declare const REVISION_FIXABLE: readonly string[]

export declare function gateSplit<T extends { kind: string }>(failures: T[], gate: boolean): { blocking: T[]; warnings: T[] }
