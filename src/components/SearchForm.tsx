'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SearchMode } from '@/lib/people/types';
import { searchHref } from '@/lib/search-href';
import { cn } from '@/lib/utils';

const MAX_LENGTH = 200;

const MODES: Array<{ value: SearchMode; label: string; hint: string }> = [
  { value: 'smart', label: 'Smart', hint: 'Top 10, reranked for relevance' },
  { value: 'instant', label: 'Instant', hint: 'Up to 50, fastest' },
];

export function SearchForm({
  initialQuery = '',
  initialMode = 'smart',
  busy = false,
  autoFocus = false,
  size = 'default',
}: {
  initialQuery?: string;
  initialMode?: SearchMode;
  busy?: boolean;
  autoFocus?: boolean;
  size?: 'default' | 'lg';
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState<SearchMode>(initialMode);
  const trimmed = query.trim();
  const tooShort = trimmed.length < 2;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (tooShort || busy) return;
    router.push(searchHref(trimmed, mode));
  }

  return (
    <form onSubmit={submit} className="w-full" role="search">
      <div
        className={cn(
          'flex w-full items-center gap-2 rounded-xl border border-input bg-card p-1.5 shadow-sm focus-within:ring-2 focus-within:ring-ring',
          size === 'lg' && 'p-2',
        )}
      >
        <Search className="ml-2 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <label htmlFor="people-query" className="sr-only">
          Describe the people you are looking for
        </label>
        <input
          id="people-query"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value.slice(0, MAX_LENGTH))}
          placeholder="e.g. AI engineers in Tel Aviv with startup experience"
          autoFocus={autoFocus}
          autoComplete="off"
          maxLength={MAX_LENGTH}
          className={cn(
            'min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground',
            size === 'lg' ? 'h-12' : 'h-10',
          )}
        />
        <Button type="submit" size={size === 'lg' ? 'lg' : 'default'} disabled={tooShort || busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {busy ? 'Searching' : 'Search'}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
        <fieldset className="flex items-center gap-1 rounded-lg bg-muted p-1">
          <legend className="sr-only">Search mode</legend>
          {MODES.map((option) => (
            <label
              key={option.value}
              title={option.hint}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1.5 font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                mode === option.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <input
                type="radio"
                name="mode"
                value={option.value}
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <span className="text-muted-foreground">
          {MODES.find((option) => option.value === mode)?.hint}
          <span className="ml-3 tabular-nums" aria-live="polite">
            {query.length}/{MAX_LENGTH}
          </span>
        </span>
      </div>
    </form>
  );
}
