// Pure: the version 4 file, the version 3 pipeline state with the per-run `denials` removed. The denial ledger is the only record of a denial now.
type Json = Record<string, unknown>

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function withoutDenials(run: unknown): unknown {
  return isRecord(run) ? Object.fromEntries(Object.entries(run).filter(([key]) => key !== 'denials')) : run
}

function ticketOf(ticket: unknown): unknown {
  return isRecord(ticket) && Array.isArray(ticket.runs) ? { ...ticket, runs: ticket.runs.map(withoutDenials) } : ticket
}

function repositoryOf(record: unknown): unknown {
  return isRecord(record) && isRecord(record.tickets) ? { ...record, tickets: Object.fromEntries(Object.entries(record.tickets).map(([key, ticket]) => [key, ticketOf(ticket)])) } : record
}

/** Never throws: anything that is not the expected shape is left for `parseFile` to judge, as before. */
export function dropRunDenials(raw: unknown): unknown {
  if (!isRecord(raw)) return raw
  const repositories = isRecord(raw.repositories) ? Object.fromEntries(Object.entries(raw.repositories).map(([repoId, record]) => [repoId, repositoryOf(record)])) : raw.repositories
  return { ...raw, version: 4, repositories }
}
