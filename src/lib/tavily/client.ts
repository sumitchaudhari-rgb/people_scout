import 'server-only';
import { cleanUrl, type FetchedPage, type WebResult } from '@/lib/brightdata/mcp';
import { MissingConfigError, readEnv } from '@/lib/env';

const TAVILY_API_URL = 'https://api.tavily.com';
const REQUEST_TIMEOUT_MS = 25_000;

export function hasTavilyApiKey(): boolean {
  return Boolean(readEnv('TAVILY_API_KEY'));
}

function getTavilyApiKey(): string {
  const key = readEnv('TAVILY_API_KEY');
  if (!key) {
    throw new MissingConfigError('TAVILY_API_KEY is not set.');
  }
  return key;
}

function combineSignals(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

interface TavilySearchResultItem {
  url?: unknown;
  title?: unknown;
  content?: unknown;
}

interface TavilySearchPayload {
  results?: TavilySearchResultItem[];
  detail?: { error?: string } | string;
  error?: string;
}

interface TavilyExtractPayload {
  results?: Array<{ url?: unknown; raw_content?: unknown; title?: unknown }>;
  detail?: { error?: string } | string;
  error?: string;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail.trim();
  if (obj.detail && typeof obj.detail === 'object') {
    const inner = (obj.detail as Record<string, unknown>).error;
    if (typeof inner === 'string' && inner.trim()) return inner.trim();
  }
  return fallback;
}

export class TavilyClient {
  constructor(
    private readonly apiKey = getTavilyApiKey(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(
    query: string,
    signal?: AbortSignal,
    options: { maxResults?: number; includeDomains?: string[] } = {},
  ): Promise<WebResult[]> {
    const response = await this.fetchImpl(`${TAVILY_API_URL}/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        max_results: options.maxResults ?? 15,
        ...(options.includeDomains?.length ? { include_domains: options.includeDomains } : {}),
      }),
      signal: combineSignals(signal, REQUEST_TIMEOUT_MS),
    });

    const payload = (await response.json().catch(() => null)) as TavilySearchPayload | null;
    if (!response.ok) {
      throw new Error(extractErrorMessage(payload, `Tavily search failed (HTTP ${response.status}).`));
    }

    const results: WebResult[] = [];
    for (const item of payload?.results ?? []) {
      const url = cleanUrl(item?.url);
      if (!url) continue;
      results.push({
        url,
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : url,
        description: typeof item.content === 'string' && item.content.trim() ? item.content.trim() : undefined,
      });
    }
    return results;
  }

  async fetchPage(url: string, signal?: AbortSignal): Promise<FetchedPage> {
    const response = await this.fetchImpl(`${TAVILY_API_URL}/extract`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        urls: [url],
        extract_depth: 'basic',
        format: 'markdown',
      }),
      signal: combineSignals(signal, REQUEST_TIMEOUT_MS),
    });

    const payload = (await response.json().catch(() => null)) as TavilyExtractPayload | null;
    if (!response.ok) {
      throw new Error(extractErrorMessage(payload, `Tavily extract failed (HTTP ${response.status}).`));
    }

    const first = payload?.results?.[0];
    if (!first || typeof first.raw_content !== 'string' || !first.raw_content.trim()) {
      throw new Error(`Tavily extract returned no content for ${url}`);
    }
    return {
      url,
      title: typeof first.title === 'string' && first.title.trim() ? first.title.trim() : undefined,
      content: first.raw_content,
    };
  }

  async close() {
    // Stateless HTTP client; nothing to close.
  }
}
