// The Search screen — a repository-scoped or all-repositories full-text search over local transcripts.
import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronLeft, Search as SearchIcon } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { useIpcQuery } from '@/renderer/data/query'
import { Page } from '@/renderer/components/page'
import { useReadiness } from '@/renderer/components/use-readiness'
import { searchDependency, searchStateOf } from '@/renderer/pages/search/model'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { ALL_REPOSITORIES, SEARCH_ACTION } from '@/renderer/lib/copy'
import { formatTimeOfDay, relativeTime } from '@/renderer/lib/time'
import type { SearchResult, SearchScope } from '@/types/search'
import { MIN_TERM_CHARS } from '@/types/search'
import {
  BACK_LABEL,
  emptyCopy,
  footnotes,
  groupHeader,
  IDLE_NOTICE,
  kindChip,
  QUERY_PLACEHOLDER,
  SEARCH_HINT,
  SEARCH_TITLE,
  SEARCHING_COPY,
  SEARCHING_LABEL,
  summaryLine,
  THIS_REPOSITORY,
  TOO_SHORT_COPY,
} from '@/renderer/pages/search/copy'

export function SearchScreen() {
  const search = useSearch({ from: ROUTE_IDS.search })
  const navigate = useNavigate()
  const [scope, setScope] = useState<SearchScope>(search.repo !== null && search.repo !== undefined ? { kind: 'repo', repoId: search.repo } : { kind: 'all' })
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState<{ readonly query: string; readonly scope: SearchScope } | null>(null)

  const result = useIpcQuery('search.query', submitted !== null ? { query: submitted.query, scope: submitted.scope } : undefined, { enabled: submitted !== null })
  const { readiness, retry, restart } = useReadiness(submitted === null ? [] : [searchDependency(result)], [() => result.refetch()])
  const state = searchStateOf(submitted !== null, readiness, result.data?.ok === true && result.data.groups.length === 0)
  const trimmedLength = query.trim().length

  function submit(): void {
    const trimmed = query.trim()
    if (trimmed.length < MIN_TERM_CHARS) {
      setSubmitted(null)
      return
    }
    setSubmitted({ query: trimmed, scope })
    restart()
  }

  return (
    <Page
      variant="page"
      header={
        <ScreenHeader className="h-auto min-h-11 flex-wrap gap-x-2 gap-y-1 py-1">
          <Button variant="ghost" size="small" onClick={() => void navigate({ to: ROUTE_IDS.history, search: {} })} aria-label={BACK_LABEL}>
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <span>{SEARCH_TITLE}</span>
          <Select value={scope.kind} onValueChange={(value) => setScope(value === 'repo' && search.repo ? { kind: 'repo', repoId: search.repo } : { kind: 'all' })}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="repo" disabled={!search.repo}>
                {THIS_REPOSITORY}
              </SelectItem>
              <SelectItem value="all">{ALL_REPOSITORIES}</SelectItem>
            </SelectContent>
          </Select>
        </ScreenHeader>
      }
      lead={
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
            className="flex gap-2"
          >
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={QUERY_PLACEHOLDER} className="min-w-0 flex-1" />
            <Button type="submit">
              <SearchIcon aria-hidden="true" className="size-3.5" />
              {SEARCH_ACTION}
            </Button>
          </form>
          <p className="text-meta text-muted-foreground">{SEARCH_HINT}</p>
        </>
      }
      state={state}
      loading={
        <>
          <p className="text-small text-muted-foreground">{SEARCHING_LABEL}</p>
          <p className="text-meta text-muted-foreground">{SEARCHING_COPY}</p>
        </>
      }
      errorMessage={readiness.kind === 'error' || readiness.kind === 'timeout' ? readiness.reason : ''}
      onRetry={retry}
      empty={
        submitted === null ? (
          trimmedLength > 0 && trimmedLength < MIN_TERM_CHARS ? (
            <p className="text-small text-danger-pill-foreground">{TOO_SHORT_COPY}</p>
          ) : (
            <p className="text-small text-muted-foreground">{IDLE_NOTICE}</p>
          )
        ) : result.data?.ok === true ? (
          <p className="wrap-anywhere text-small text-muted-foreground">{emptyCopy(result.data)}</p>
        ) : null
      }
    >
      {result.data?.ok === true ? <SearchResults data={result.data} /> : null}
    </Page>
  )
}

function SearchResults({ data }: { readonly data: Extract<SearchResult, { readonly ok: true }> }) {
  const navigate = useNavigate()

  return (
    <div className="flex min-w-0 flex-col gap-3 wrap-anywhere">
      <p className="text-small text-muted-foreground">{summaryLine(data)}</p>
      {data.groups.map((group) => (
        <div key={`${group.sessionId}:${group.agentId ?? ''}`} className="flex flex-col gap-1">
          <div className="text-meta font-medium text-muted-foreground">{groupHeader(group, relativeTime(group.idleMs))}</div>
          <div className="flex flex-col gap-1">
            {group.hits.map((hit, index) => {
              const { text, matchStart, matchLength } = hit.snippet
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: ROUTE_IDS.transcript,
                      params: { sessionId: group.sessionId },
                      search: { agentId: group.agentId, from: 'search', focusIndex: hit.entryIndex, title: group.label, item: null },
                    })
                  }
                  className="flex flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
                    <span>{kindChip(hit)}</span>
                    <span>{formatTimeOfDay(hit.timestamp)}</span>
                  </div>
                  <div className="text-small">
                    {text.slice(0, matchStart)}
                    <mark>{text.slice(matchStart, matchStart + matchLength)}</mark>
                    {text.slice(matchStart + matchLength)}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {footnotes(data).map((note) => (
        <p key={note} className="text-meta text-muted-foreground">
          {note}
        </p>
      ))}
    </div>
  )
}
