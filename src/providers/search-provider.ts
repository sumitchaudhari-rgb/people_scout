import 'server-only';
import { BrightDataMcp, type FetchedPage, type WebResult } from '@/lib/brightdata/mcp';
import { readEnv } from '@/lib/env';
import { fetchPageDirect } from '@/lib/research/direct-fetch';
import { hasTavilyApiKey, TavilyClient } from '@/lib/tavily/client';

export interface WebSearchProviderSession {
  search(query: string, signal?: AbortSignal): Promise<WebResult[]>;
  fetchPage(url: string, signal?: AbortSignal): Promise<FetchedPage>;
  close?(): Promise<void>;
}

export function hasBrightDataKey(): boolean {
  return Boolean(readEnv('BRIGHTDATA_API_KEY'));
}

export function hasTavilyProvider(): boolean {
  return hasTavilyApiKey();
}

export function hasPrimarySearchProvider(): boolean {
  return hasBrightDataKey() || hasTavilyProvider();
}

export function createResilientResearchSession(options: {
  primary: WebSearchProviderSession;
  secondary?: WebSearchProviderSession;
  directFetch?: (url: string, signal?: AbortSignal) => Promise<FetchedPage>;
}): WebSearchProviderSession {
  const { primary, secondary, directFetch } = options;

  return {
    async search(query, signal) {
      try {
        return await primary.search(query, signal);
      } catch (primaryError) {
        if (signal?.aborted || !secondary) throw primaryError;
        try {
          return await secondary.search(query, signal);
        } catch {
          throw primaryError;
        }
      }
    },

    async fetchPage(url, signal) {
      try {
        return await primary.fetchPage(url, signal);
      } catch (primaryError) {
        if (signal?.aborted) throw primaryError;

        if (secondary) {
          try {
            return await secondary.fetchPage(url, signal);
          } catch {
            if (signal?.aborted) throw primaryError;
          }
        }

        if (directFetch) {
          try {
            return await directFetch(url, signal);
          } catch {
            // Rethrow the primary provider error when every fallback fails.
          }
        }

        throw primaryError;
      }
    },

    async close() {
      await Promise.allSettled([primary.close?.(), secondary?.close?.()]);
    },
  };
}

/** Connects the configured web research provider with page-fetch fallbacks. */
export async function connectResearchProvider(): Promise<WebSearchProviderSession> {
  if (hasBrightDataKey()) {
    const primary = await BrightDataMcp.connect();
    const secondary = hasTavilyProvider() ? new TavilyClient() : undefined;
    return createResilientResearchSession({
      primary,
      secondary,
      directFetch: fetchPageDirect,
    });
  }
  if (hasTavilyProvider()) {
    return createResilientResearchSession({
      primary: new TavilyClient(),
      directFetch: fetchPageDirect,
    });
  }
  return BrightDataMcp.connect();
}

/** Connects the configured web search fallback provider for people search (Tavily primary, MCP fallback). */
export async function connectWebPeopleProvider(): Promise<WebSearchProviderSession> {
  if (hasTavilyProvider()) {
    return new TavilyClient();
  }
  return BrightDataMcp.connect();
}
