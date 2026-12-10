import type { SearchMode } from '@/lib/people/types';

/** URL of the results page for a query, shared by server and client components. */
export function searchHref(query: string, mode: SearchMode) {
  return `/search?${new URLSearchParams({ q: query, mode }).toString()}`;
}
