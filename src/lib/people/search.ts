import 'server-only';
import { extractLinkedInId, parseLinkedInSerpResult } from '@/lib/people/linkedin-serp';
import type { Person, SearchMode } from '@/lib/people/types';
import { getServerContainer } from '@/providers/container';
import {
  buildWebPeopleQueries,
  type SearchFallbackDeps,
  type WebSearchClient,
} from '@/services/people-service';

export {
  buildWebPeopleQueries,
  extractLinkedInId,
  parseLinkedInSerpResult,
  type SearchFallbackDeps,
  type WebSearchClient,
};

export function cachePeople(people: Person[]): void {
  getServerContainer().peopleService.cachePeople(people);
}

export function getCachedPerson(id: string): Person | undefined {
  return getServerContainer().peopleService.getCachedPerson(id);
}

export function clearPersonCache(): void {
  getServerContainer().peopleService.clearCache();
}

export function searchPeopleViaWeb(
  options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
  deps: SearchFallbackDeps = {},
) {
  return getServerContainer().peopleService.searchViaWeb(options, deps);
}

export function getPersonViaWeb(
  id: string,
  deps: SearchFallbackDeps = {},
  signal?: AbortSignal,
) {
  return getServerContainer().peopleService.getViaWeb(id, deps, signal);
}

export function searchPeopleWithFallback(
  options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
  deps: SearchFallbackDeps = {},
) {
  return getServerContainer().peopleService.search(options, deps);
}

export function getPersonByIdWithFallback(
  id: string,
  deps: SearchFallbackDeps = {},
) {
  return getServerContainer().peopleService.getById(id, deps);
}
