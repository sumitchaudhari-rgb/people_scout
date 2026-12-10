import 'server-only';
import { getPersonById, searchPeople } from '@/lib/brightdata/business-search';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';
import { hasBrightDataKey } from '@/providers/search-provider';

export interface PeopleDirectoryAdapter {
  isConfigured(): boolean;
  search(options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal }): Promise<SearchResponse>;
  getById(id: string): Promise<Person | null>;
}

/**
 * Adapter around Bright Data Business Search external API.
 * All direct HTTP calls remain isolated inside `src/lib/brightdata/business-search.ts`.
 */
export class BrightDataBusinessSearchAdapter implements PeopleDirectoryAdapter {
  isConfigured(): boolean {
    return hasBrightDataKey();
  }

  search(options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal }): Promise<SearchResponse> {
    return searchPeople(options);
  }

  getById(id: string): Promise<Person | null> {
    return getPersonById(id);
  }
}
