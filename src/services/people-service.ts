import 'server-only';
import type { LanguageModel } from 'ai';
import type { PeopleDirectoryAdapter } from '@/adapters/business-search-adapter';
import type {
  DefaultWebResearchAdapter,
  FreePeopleSearchAdapter,
} from '@/adapters/web-search-adapter';
import { BusinessSearchError, getPersonById, searchPeople } from '@/lib/brightdata/business-search';
import type { WebResult } from '@/lib/brightdata/mcp';
import { MissingConfigError } from '@/lib/env';
import { getFreePersonById, searchPeopleViaFreeSources } from '@/lib/people/free-search';
import { extractLinkedInId, parseLinkedInSerpResult } from '@/lib/people/linkedin-serp';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';
import type { PersonRepository } from '@/repositories/person-repository';
import type { SearchRepository } from '@/repositories/search-repository';
import type { HistoryService } from '@/services/history-service';
import type { LlmService } from '@/services/llm-service';

const SEARCH_CACHE_TTL_MS = 120_000;
const SMART_LIMIT = 10;
const INSTANT_LIMIT = 50;

export interface WebSearchClient {
  search(query: string, signal?: AbortSignal): Promise<WebResult[]>;
  close?(): Promise<void>;
}

export interface SearchFallbackDeps {
  businessSearch?: typeof searchPeople;
  businessLookup?: typeof getPersonById;
  connectWeb?: () => Promise<WebSearchClient>;
  getModel?: () => LanguageModel | undefined;
  freeSearch?: typeof searchPeopleViaFreeSources;
  freeLookup?: typeof getFreePersonById;
}

export function buildWebPeopleQueries(query: string): string[] {
  const directSlug = extractLinkedInId(query);
  if (directSlug) return [`site:linkedin.com/in/${directSlug}`];

  return [`site:linkedin.com/in ${query.trim()}`];
}

const globalState = globalThis as typeof globalThis & {
  __peoplescoutBusinessDenied?: boolean;
};

/**
 * Service coordinating people search and profile lookup across:
 * - Repository layer (`PersonRepository`, `SearchRepository` -> SQLite)
 * - API adapters (`PeopleDirectoryAdapter`, `WebResearchAdapter`, `FreePeopleSearchAdapter`)
 * - Other services (`LlmService`, `HistoryService`)
 */
export class PeopleService {
  constructor(
    private readonly personRepo: PersonRepository,
    private readonly searchRepo: SearchRepository,
    private readonly directoryAdapter: PeopleDirectoryAdapter,
    private readonly webAdapter: DefaultWebResearchAdapter,
    private readonly freeAdapter: FreePeopleSearchAdapter,
    private readonly llmService: LlmService,
    private readonly historyService: HistoryService,
  ) {}

  cachePeople(people: Person[]): void {
    this.personRepo.upsertMany(people);
  }

  getCachedPerson(id: string): Person | undefined {
    return this.personRepo.findById(id) ?? undefined;
  }

  clearCache(): void {
    this.personRepo.clear();
    this.searchRepo.clearCache();
    globalState.__peoplescoutBusinessDenied = false;
  }

  async searchViaWeb(
    options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
    deps: SearchFallbackDeps = {},
  ): Promise<SearchResponse> {
    const started = Date.now();
    const limit = Math.min(
      Math.max(1, options.limit ?? (options.mode === 'smart' ? SMART_LIMIT : INSTANT_LIMIT)),
      options.mode === 'smart' ? SMART_LIMIT : INSTANT_LIMIT,
    );
    const useSearchCache = !deps.connectWeb && !deps.getModel;
    const cacheKey = `${options.mode}|${limit}|${options.query.trim().toLowerCase()}`;
    if (useSearchCache) {
      const hit = this.searchRepo.getCachedResponse(cacheKey, SEARCH_CACHE_TTL_MS);
      if (hit) return { ...hit, tookMs: Date.now() - started };
    }

    const queries = buildWebPeopleQueries(options.query);
    const connect = deps.connectWeb ?? (() => this.webAdapter.connectForPeopleSearch());
    const client = await connect();
    let results: WebResult[] = [];
    try {
      const settled = await Promise.allSettled(queries.map((q) => client.search(q, options.signal)));
      const fulfilled = settled.filter((r): r is PromiseFulfilledResult<WebResult[]> => r.status === 'fulfilled');
      if (fulfilled.length === 0) {
        const firstError = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        throw firstError?.reason ?? new Error('Web search failed.');
      }
      results = fulfilled.flatMap((r) => r.value);
    } finally {
      await client.close?.();
    }

    const seen = new Set<string>();
    const candidates: Person[] = [];
    for (const item of results) {
      const person = parseLinkedInSerpResult(item);
      if (!person) continue;
      const key = person.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(person);
    }
    if (results.length > 0 && candidates.length === 0) {
      console.warn(`[search:web] 0 LinkedIn profiles parsed from ${results.length} raw results.`);
    }

    let people = candidates.slice(0, limit);
    if (options.mode === 'smart' && candidates.length > 0 && !options.signal?.aborted) {
      const model = deps.getModel ? deps.getModel() : this.llmService.getOptionalModel();
      if (model) {
        try {
          const refined = await this.llmService.refinePeopleFromSnippets(
            options.query,
            candidates,
            limit,
            options.signal,
            model,
          );
          if (refined.length > 0) people = refined;
        } catch {
          // Fall back to deterministic SERP parsing if LLM extraction fails.
        }
      }
    }

    this.cachePeople(people);
    const response: SearchResponse = {
      people,
      mode: options.mode,
      query: options.query.trim(),
      matched: people.length,
      coveragePercent: 100,
      source: 'web-search',
      tookMs: Date.now() - started,
    };
    if (useSearchCache) {
      this.searchRepo.setCachedResponse(cacheKey, options.query.trim(), options.mode, response);
    }
    return response;
  }

  async getViaWeb(
    id: string,
    deps: SearchFallbackDeps = {},
    signal?: AbortSignal,
  ): Promise<Person | null> {
    const cached = this.getCachedPerson(id);
    if (cached) return cached;

    const connect = deps.connectWeb ?? (() => this.webAdapter.connectForPeopleSearch());
    const client = await connect();
    try {
      const results = await client.search(`site:linkedin.com/in/${id}`, signal);
      const parsed = results.map(parseLinkedInSerpResult).filter((p): p is Person => p !== null);
      const exact = parsed.find((p) => p.id.toLowerCase() === id.toLowerCase()) ?? parsed[0] ?? null;
      if (exact) this.cachePeople([exact]);
      return exact;
    } finally {
      await client.close?.();
    }
  }

  private async runFreeSearch(
    options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
    deps: SearchFallbackDeps,
  ): Promise<SearchResponse> {
    const result = deps.freeSearch ? await deps.freeSearch(options) : await this.freeAdapter.search(options);
    this.cachePeople(result.people);
    return result;
  }

  async search(
    options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal; recordHistory?: boolean },
    deps: SearchFallbackDeps = {},
  ): Promise<SearchResponse> {
    const result = await this.executeSearchWithFallback(options, deps);
    this.cachePeople(result.people);
    if (options.recordHistory) {
      this.historyService.recordSearch({
        query: options.query,
        mode: options.mode,
        count: result.people.length,
        at: Date.now(),
      });
    }
    return result;
  }

  private async executeSearchWithFallback(
    options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
    deps: SearchFallbackDeps,
  ): Promise<SearchResponse> {
    const skipBusiness =
      !deps.businessSearch &&
      (globalState.__peoplescoutBusinessDenied ||
        (!this.directoryAdapter.isConfigured() && this.webAdapter.hasTavilyFallback()));

    if (skipBusiness) {
      try {
        return await this.searchViaWeb(options, deps);
      } catch (error) {
        if (error instanceof MissingConfigError) {
          return this.runFreeSearch(options, deps);
        }
        throw error;
      }
    }

    try {
      const result = deps.businessSearch
        ? await deps.businessSearch(options)
        : await this.directoryAdapter.search(options);
      return { ...result, source: 'business-search' };
    } catch (error) {
      if (error instanceof MissingConfigError) {
        return this.runFreeSearch(options, deps);
      }
      if (error instanceof BusinessSearchError && error.status === 403) {
        if (!deps.businessSearch) globalState.__peoplescoutBusinessDenied = true;
        try {
          return await this.searchViaWeb(options, deps);
        } catch (webError) {
          if (webError instanceof MissingConfigError) {
            return this.runFreeSearch(options, deps);
          }
          throw webError;
        }
      }
      throw error;
    }
  }

  async getById(id: string, deps: SearchFallbackDeps = {}): Promise<Person | null> {
    const cached = this.getCachedPerson(id);
    if (cached && (id.startsWith('gh-') || id.startsWith('so-'))) {
      return cached;
    }
    if (id.startsWith('gh-') || id.startsWith('so-')) {
      const person = deps.freeLookup ? await deps.freeLookup(id) : await this.freeAdapter.getById(id);
      if (person) this.cachePeople([person]);
      return person;
    }

    const skipBusiness =
      !deps.businessLookup &&
      (globalState.__peoplescoutBusinessDenied ||
        (!this.directoryAdapter.isConfigured() && this.webAdapter.hasTavilyFallback()));

    if (cached && skipBusiness) {
      return cached;
    }
    if (skipBusiness) {
      try {
        return await this.getViaWeb(id, deps);
      } catch (error) {
        if (error instanceof MissingConfigError) return cached ?? null;
        throw error;
      }
    }

    try {
      const person = deps.businessLookup
        ? await deps.businessLookup(id)
        : await this.directoryAdapter.getById(id);
      if (person) this.cachePeople([person]);
      return person;
    } catch (error) {
      if (error instanceof MissingConfigError) {
        return cached ?? null;
      }
      if (error instanceof BusinessSearchError && error.status === 403) {
        if (!deps.businessLookup) globalState.__peoplescoutBusinessDenied = true;
        try {
          return await this.getViaWeb(id, deps);
        } catch (webError) {
          if (webError instanceof MissingConfigError) return cached ?? null;
          throw webError;
        }
      }
      throw error;
    }
  }
}
