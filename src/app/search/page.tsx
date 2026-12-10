'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { PersonCard } from '@/components/PersonCard';
import { SearchForm } from '@/components/SearchForm';
import { SetupNotice } from '@/components/SetupNotice';
import { Alert, Card } from '@/components/ui/card';
import { searchPeopleApi } from '@/lib/client/api';
import { saveSearch } from '@/lib/client/storage';
import type { SearchMode, SearchResponse } from '@/lib/people/types';

const INSTANT_LIMIT = 50;

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; result: SearchResponse };

/** The settled outcome of one request, tagged with the query it answers. */
type Settled = { key: string } & ({ kind: 'error'; message: string } | { kind: 'done'; result: SearchResponse });

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 6 }, (_, index) => (
        <Card key={index} className="h-48 animate-pulse p-5">
          <div className="flex gap-4">
            <div className="size-14 rounded-full bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-2/3 rounded bg-muted" />
              <div className="h-3 w-full rounded bg-muted" />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function SearchResults() {
  const params = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const mode: SearchMode = params.get('mode') === 'instant' ? 'instant' : 'smart';
  const key = `${mode}|${query}`;
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    searchPeopleApi({
      query,
      mode,
      limit: mode === 'instant' ? INSTANT_LIMIT : undefined,
      signal: controller.signal,
    })
      .then((result) => {
        setSettled({ key, kind: 'done', result });
        saveSearch({ query, mode, count: result.people.length, at: Date.now() });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setSettled({ key, kind: 'error', message: error.message });
      });
    return () => controller.abort();
  }, [key, query, mode]);

  // Derive what to show: a result counts only if it answers the current URL.
  const state: State =
    query.length < 2 ? { kind: 'idle' } : settled && settled.key === key ? settled : { kind: 'loading' };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="max-w-3xl">
        {/* key resets the form when the URL changes (back/forward, example links). */}
        <SearchForm key={`${query}|${mode}`} initialQuery={query} initialMode={mode} busy={state.kind === 'loading'} autoFocus={!query} />
      </div>

      <div className="mt-8">
        <SetupNotice />
        {state.kind === 'idle' ? (
          <p className="text-muted-foreground">Describe the people you are looking for to start a search.</p>
        ) : null}
        {state.kind === 'loading' ? (
          <>
            <p className="mb-4 text-sm text-muted-foreground" role="status">
              Searching {mode === 'smart' ? 'and reranking ' : ''}profiles…
            </p>
            <SkeletonGrid />
          </>
        ) : null}
        {state.kind === 'error' ? <Alert>{state.message}</Alert> : null}
        {state.kind === 'done' ? <Results result={state.result} /> : null}
      </div>
    </main>
  );
}

function Results({ result }: { result: SearchResponse }) {
  if (result.people.length === 0) {
    return (
      <Card className="p-10 text-center">
        <p className="text-lg font-medium">No matching profiles</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Try fewer conditions, a broader location or Instant mode. No match here does not mean the person does not exist.
        </p>
      </Card>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">{result.people.length}</span>{' '}
          {result.people.length === 1 ? 'person' : 'people'} for “{result.query}”
        </p>
        <p className="tabular-nums">
          {result.source === 'web-search' ? 'Web search · ' : ''}
          {result.mode === 'smart' ? 'Smart' : 'Instant'} · {(result.tookMs / 1000).toFixed(1)}s
        </p>
      </div>
      {result.coveragePercent < 100 ? (
        <Alert tone="info" className="mb-4">
          Partial results: {result.coveragePercent}% of the index answered. Try the search again for complete results.
        </Alert>
      ) : null}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {result.people.map((person, index) => (
          <li key={person.id} className="min-w-0">
            <PersonCard person={person} rank={index + 1} />
          </li>
        ))}
      </ul>
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={null}>
      <SearchResults />
    </Suspense>
  );
}
