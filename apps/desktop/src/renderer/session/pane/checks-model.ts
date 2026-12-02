// Pure: the latest run of each configured check, read from the session's transcript — no DOM, no IPC.
import type { ToolCallEntry, TranscriptEntry } from '@/utils/sessions/transcript'
import type { TabCount } from '@/renderer/session/pane/model'

export type CheckStatus = 'passed' | 'failed' | 'running' | 'not-run'

export interface CheckRow {
  readonly run: string
  readonly status: CheckStatus
  readonly ranAt: string | null
  readonly durationMs: number | null
  readonly error: string | null
  readonly entryUuid: string | null
}

export type ChecksState = 'no-repo' | 'none-configured' | 'never-ran' | 'rows'

const ERROR_TAIL_LINES = 12
const ERROR_MAX_LINES = 40
const FAIL_LINE = /^\s*FAIL\b/

export function matchesCheck(command: string, run: string): boolean {
  const trimmed = command.trim()
  return trimmed === run || trimmed.startsWith(`${run} `)
}

function bashCallOf(entry: TranscriptEntry): ToolCallEntry | null {
  if (entry.type !== 'tool-call' || entry.name !== 'Bash') return null
  if (entry.parentToolUseId !== undefined || entry.detail?.kind !== 'bash') return null
  return entry
}

function durationOf(call: ToolCallEntry): number | null {
  const at = call.result?.at
  if (at === undefined) return null
  const ms = Date.parse(at) - Date.parse(call.timestamp)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

function errorTextOf(call: ToolCallEntry, interrupted: boolean): string {
  const lines = (call.result?.payload.text ?? '').split('\n')
  const failLines = lines.filter((line) => FAIL_LINE.test(line)).map((line) => line.replace(FAIL_LINE, '').trim())
  if (failLines.length > 0) return failLines.slice(0, ERROR_MAX_LINES).join('\n')
  const body = lines.filter((line) => line.trim() !== '')
  const withoutExit = body[0] !== undefined && /^Exit code \d+/.test(body[0]) ? body.slice(1) : body
  if (withoutExit.length === 0) return interrupted ? 'Interrupted.' : ''
  return withoutExit.slice(-ERROR_TAIL_LINES).join('\n')
}

function rowOf(run: string, call: ToolCallEntry | null): CheckRow {
  if (call === null) return { run, status: 'not-run', ranAt: null, durationMs: null, error: null, entryUuid: null }
  const base = { run, ranAt: call.timestamp, entryUuid: call.uuid }
  if (call.result === null) return { ...base, status: 'running', durationMs: null, error: null }
  const detail = call.detail?.kind === 'bash' ? call.detail : null
  const interrupted = detail?.interrupted === true
  const failed = interrupted || (detail?.exitCode ?? 0) !== 0 || call.result.isError || call.result.payload.text.split('\n').some((line) => FAIL_LINE.test(line))
  if (!failed) return { ...base, status: 'passed', durationMs: durationOf(call), error: null }
  return { ...base, status: 'failed', durationMs: durationOf(call), error: errorTextOf(call, interrupted) }
}

/** One row per configured check, in config order; the latest top-level Bash call matching it wins. */
export function checkRowsOf(checks: readonly string[], entries: readonly TranscriptEntry[]): readonly CheckRow[] {
  const latest = new Map<string, ToolCallEntry>()
  for (const entry of entries) {
    const call = bashCallOf(entry)
    if (call === null || call.detail?.kind !== 'bash') continue
    const command = call.detail.command
    for (const run of checks) {
      if (!matchesCheck(command, run)) continue
      const prior = latest.get(run)
      if (prior === undefined || call.timestamp >= prior.timestamp) latest.set(run, call)
    }
  }
  return checks.map((run) => rowOf(run, latest.get(run) ?? null))
}

export function checksCountOf(rows: readonly CheckRow[]): TabCount {
  if (rows.length === 0 || rows.every((row) => row.status === 'not-run')) return null
  const passed = rows.filter((row) => row.status === 'passed').length
  return { text: `${String(passed)}/${String(rows.length)}`, tone: rows.some((row) => row.status === 'failed') ? 'danger' : 'default' }
}

export function checksStateOf(repoId: string | null, checks: readonly string[], rows: readonly CheckRow[]): ChecksState {
  if (repoId === null) return 'no-repo'
  if (checks.length === 0) return 'none-configured'
  return rows.every((row) => row.status === 'not-run') ? 'never-ran' : 'rows'
}
