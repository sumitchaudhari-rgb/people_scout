import 'server-only';
import { getFreePersonById, searchPeopleViaFreeSources } from '@/lib/people/free-search';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';
import {
  connectResearchProvider,
  connectWebPeopleProvider,
  hasPrimarySearchProvider,
  hasTavilyProvider,
  type WebSearchProviderSession,
} from '@/providers/search-provider';

export type WebSearchSession = WebSearchProviderSession;

export interface WebResearchAdapter {
  hasPrimaryBackend(): boolean;
  hasTavilyFallback(): boolean;
  connect(): Promise<WebSearchSession>;
}

export interface FreePeopleSearchAdapter {
  search(options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal }): Promise<SearchResponse>;
  getById(id: string): Promise<Person | null>;
}

/**
 * Adapter around external web-search/fetch providers (Bright Data MCP and Tavily).
 */
export class DefaultWebResearchAdapter implements WebResearchAdapter {
  hasPrimaryBackend(): boolean {
    return hasPrimarySearchProvider();
  }

  hasTavilyFallback(): boolean {
    return hasTavilyProvider();
  }

  connect(): Promise<WebSearchSession> {
    return connectResearchProvider();
  }

  connectForPeopleSearch(): Promise<WebSearchSession> {
    return connectWebPeopleProvider();
  }
}

/**
 * Adapter around unauthenticated public developer search providers (DuckDuckGo, GitHub, Stack Exchange).
 */
export class DefaultFreePeopleAdapter implements FreePeopleSearchAdapter {
  search(options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal }): Promise<SearchResponse> {
    return searchPeopleViaFreeSources(options);
  }

  getById(id: string): Promise<Person | null> {
    return getFreePersonById(id);
  }
}
