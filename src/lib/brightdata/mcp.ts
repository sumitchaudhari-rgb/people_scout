import 'server-only';
import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import { getBrightDataApiKey } from '@/lib/env';

/**
 * Web search and page fetching for research reports, through the hosted
 * Bright Data MCP server. It needs only the API key: no zones to create.
 * Docs: https://docs.brightdata.com/products/mcp-server/tools
 */
const MCP_URL = 'https://mcp.brightdata.com/mcp';
const TOOLS = ['search_engine', 'web_fetch'] as const;

export interface WebResult {
  url: string;
  title: string;
  description?: string;
}

export interface FetchedPage {
  url: string;
  title?: string;
  content: string;
}

export class BrightDataMcp {
  private constructor(private readonly client: MCPClient) {}

  static async connect(): Promise<BrightDataMcp> {
    // Keep the commas literal: the server does not decode `%2C` in `tools`
    // and would silently expose only the first tool.
    const url = `${MCP_URL}?tools=${TOOLS.join(',')}`;
    const client = await createMCPClient({
      transport: {
        type: 'http',
        url,
        headers: { Authorization: `Bearer ${getBrightDataApiKey()}` },
      },
      clientName: 'peoplescout',
    });
    return new BrightDataMcp(client);
  }

  async search(query: string, signal?: AbortSignal): Promise<WebResult[]> {
    const text = await this.call('search_engine', { query }, signal, 60_000);
    return parseSearchResults(text);
  }

  async fetchPage(url: string, signal?: AbortSignal): Promise<FetchedPage> {
    const text = await this.call('web_fetch', { url, format: 'markdown' }, signal, 60_000);
    const payload = parseJson(unwrapUntrusted(text)) as
      | { url?: string; title?: string; content?: string }
      | null;
    if (!payload || typeof payload.content !== 'string' || !payload.content.trim()) {
      throw new Error(`web_fetch returned no content for ${url}`);
    }
    return { url, title: payload.title, content: payload.content };
  }

  async close() {
    await this.client.close().catch(() => undefined);
  }

  private async call(
    name: (typeof TOOLS)[number],
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
    timeout: number,
  ): Promise<string> {
    const result = await this.client.callTool({
      name,
      arguments: args,
      options: { signal, timeout },
    });
    const text = (Array.isArray(result.content) ? result.content : [])
      .map((part) => (part && part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
    if (result.isError) {
      throw new Error(text || `${name} failed`);
    }
    return text;
  }
}

/**
 * Bright Data MCP wraps web content in an envelope:
 *   SECURITY NOTICE ... =====UNTRUSTED_<id>_BEGIN===== {json} =====UNTRUSTED_<id>_END=====
 * Return the payload between the markers that carry the notice's own ID.
 * Text without an envelope is returned unchanged.
 */
export function unwrapUntrusted(text: string): string {
  const id = text.match(/\(id ([a-f0-9]+)\)/)?.[1] ?? text.match(/=====UNTRUSTED_([a-f0-9]+)_BEGIN=====/)?.[1];
  if (!id) return text.trim();
  const begin = `=====UNTRUSTED_${id}_BEGIN=====`;
  const end = `=====UNTRUSTED_${id}_END=====`;
  const start = text.indexOf(begin);
  const stop = text.lastIndexOf(end);
  if (start === -1 || stop === -1 || stop < start) return text.trim();
  return text.slice(start + begin.length, stop).trim();
}

function parseJsonRecords(items: unknown[]): WebResult[] {
  const results: WebResult[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const url = cleanUrl(record.link ?? record.url);
    if (!url) continue;
    const rawDesc = typeof record.description === 'string' ? record.description : record.snippet;
    results.push({
      url,
      title: typeof record.title === 'string' && record.title.trim() ? record.title.trim() : url,
      description: typeof rawDesc === 'string' && rawDesc.trim() ? rawDesc.trim() : undefined,
    });
  }
  return results;
}

const MD_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/;

/**
 * Parse search_engine output whether it arrives as JSON (`{ organic }`)
 * or as Markdown SERP links (returned by engines like Bing).
 */
export function parseSearchResults(text: string): WebResult[] {
  const unwrapped = unwrapUntrusted(text);
  const payload = parseJson(unwrapped);
  if (Array.isArray(payload)) return parseJsonRecords(payload);
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.organic)) return parseJsonRecords(obj.organic);
    if (Array.isArray(obj.results)) return parseJsonRecords(obj.results);
  }

  const lines = unwrapped.split(/\r?\n/);
  const seen = new Set<string>();
  const results: WebResult[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(MD_LINK_RE);
    if (!match) continue;
    const url = cleanUrl(match[2]);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const descLines: string[] = [];
    for (let j = i + 1; j < lines.length && descLines.length < 2; j++) {
      const next = lines[j].trim();
      if (!next) {
        if (descLines.length > 0) break;
        continue;
      }
      if (MD_LINK_RE.test(next) || next.startsWith('#')) break;
      descLines.push(next);
    }

    const title = match[1].replace(/\s+/g, ' ').trim();
    results.push({
      url,
      title: title || url,
      description: descLines.length ? descLines.join(' ') : undefined,
    });
  }
  return results;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const TRACKING_PARAMS = /^(utm_\w+|msockid|fbclid|gclid|ref|ref_src)$/i;

/** Keep http(s) URLs only, without fragments or tracking parameters. */
export function cleanUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return undefined;
  }
}
