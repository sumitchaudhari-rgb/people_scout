import 'server-only';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import type { FetchedPage } from '@/lib/brightdata/mcp';

const DEFAULT_MAX_HEADER_SIZE = 262_144; // 256 KiB (Node's fetch defaults to 16 KiB)
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export type DirectHttpResponse = Readable & {
  statusCode?: number;
  headers: http.IncomingHttpHeaders;
};

export type DirectRequestFn = (
  target: URL,
  maxHeaderSize: number,
  signal: AbortSignal,
) => Promise<DirectHttpResponse>;

export interface DirectFetchOptions {
  maxHeaderSize?: number;
  timeoutMs?: number;
  requestImpl?: DirectRequestFn;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(ip)) return true;
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice('::ffff:'.length);
    if (net.isIPv4(tail)) return isPrivateIpv4(tail);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIpv4(v4);
    }
  }
  return false;
}

export function isDisallowedHost(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) return isPrivateIpv4(host);
  if (ipVersion === 6) return isPrivateIpv6(host);
  return false;
}

function validateTargetUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme: ${parsed.protocol}`);
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error(`Refusing to fetch private or local host: ${parsed.hostname}`);
  }
  return parsed;
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  ndash: '–',
  mdash: '—',
  hellip: '…',
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return full;
  });
}

function stripTagsToText(fragment: string): string {
  const cleaned = fragment
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|aside|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<(h[1-6]|li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decodeHtmlEntities(cleaned)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\r?\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractTextFromHtml(html: string): { title?: string; content: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() || undefined : undefined;

  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch) {
    const mainText = stripTagsToText(mainMatch[1]);
    if (mainText.length >= 200) {
      return { title, content: mainText };
    }
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const content = stripTagsToText(bodyMatch?.[1] ?? html);
  return { title, content };
}

function isAllowedContentType(header: string | undefined): boolean {
  if (!header) return true;
  const mime = header.split(';')[0].trim().toLowerCase();
  return mime.startsWith('text/') || mime === 'application/xhtml+xml';
}

function detectCharset(contentType: string | undefined): string {
  const match = contentType?.match(/charset=([^;\s"']+)/i);
  const label = match?.[1]?.trim().toLowerCase();
  if (!label) return 'utf-8';
  try {
    new TextDecoder(label);
    return label;
  } catch {
    return 'utf-8';
  }
}

function isBotChallenge(title: string | undefined, text: string): boolean {
  const lowerTitle = title?.toLowerCase() ?? '';
  if (
    lowerTitle === 'just a moment...' ||
    lowerTitle.includes('attention required! | cloudflare') ||
    lowerTitle === 'access denied'
  ) {
    return true;
  }
  return text.length < 600 && /enable javascript and cookies to continue/i.test(text);
}

function requestOnce(
  target: URL,
  maxHeaderSize: number,
  signal: AbortSignal,
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }

    const transport = target.protocol === 'https:' ? https : http;
    const req = transport.request(
      target,
      {
        method: 'GET',
        maxHeaderSize,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
    );

    const onAbort = () => {
      const reason = signal.reason instanceof Error ? signal.reason : new Error('Request aborted');
      req.destroy(reason);
    };

    signal.addEventListener('abort', onAbort, { once: true });
    req.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    req.end();
  });
}

async function readResponseText(res: DirectHttpResponse, signal: AbortSignal): Promise<string> {
  const encodingHeader = String(res.headers['content-encoding'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  let stream: NodeJS.ReadableStream = res;
  if (encodingHeader === 'gzip' || encodingHeader === 'x-gzip') {
    stream = res.pipe(zlib.createGunzip());
  } else if (encodingHeader === 'deflate') {
    stream = res.pipe(zlib.createInflate());
  } else if (encodingHeader === 'br') {
    stream = res.pipe(zlib.createBrotliDecompress());
  }

  const onSourceError = (err: Error) => {
    if (stream !== res && 'destroy' in stream && typeof stream.destroy === 'function') {
      stream.destroy(err);
    }
  };
  if (stream !== res) {
    res.on('error', onSourceError);
  }

  const chunks: Buffer[] = [];
  let total = 0;

  const onAbort = () => {
    res.destroy();
    if (stream !== res && 'destroy' in stream && typeof stream.destroy === 'function') {
      stream.destroy(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
    }
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    for await (const chunk of stream) {
      if (signal.aborted) {
        throw signal.reason ?? new DOMException('Aborted', 'AbortError');
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        break;
      }
      chunks.push(buf);
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    res.off('error', onSourceError);
    if (stream !== res && 'destroy' in stream && typeof stream.destroy === 'function') {
      stream.destroy();
    }
    if (!res.destroyed) {
      res.destroy();
    }
  }

  const contentType = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : undefined;
  const charset = detectCharset(contentType);
  return new TextDecoder(charset, { fatal: false }).decode(Buffer.concat(chunks));
}

/**
 * Direct HTTP(S) page fetch fallback using Node's `http`/`https` modules with an
 * increased `maxHeaderSize` so pages whose response headers exceed Node's default
 * 16 KiB `fetch` limit still succeed.
 */
export async function fetchPageDirect(
  rawUrl: string,
  signal?: AbortSignal,
  options: DirectFetchOptions = {},
): Promise<FetchedPage> {
  const maxHeaderSize = options.maxHeaderSize ?? DEFAULT_MAX_HEADER_SIZE;
  const requestImpl = options.requestImpl ?? requestOnce;
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let current = validateTargetUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestImpl(current, maxHeaderSize, combinedSignal);
    const status = res.statusCode ?? 0;

    if (status >= 300 && status < 400 && typeof res.headers.location === 'string') {
      res.resume();
      const nextUrl = new URL(res.headers.location, current);
      current = validateTargetUrl(nextUrl.toString());
      continue;
    }

    if (status < 200 || status >= 300) {
      res.resume();
      throw new Error(`Direct fetch returned HTTP ${status} for ${rawUrl}`);
    }

    const contentType = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : undefined;
    if (!isAllowedContentType(contentType)) {
      res.resume();
      throw new Error(`Unsupported content-type "${contentType}" for ${rawUrl}`);
    }

    const rawBody = await readResponseText(res, combinedSignal);
    const mime = contentType?.split(';')[0].trim().toLowerCase() ?? '';
    const isPlain = mime === 'text/plain' || mime === 'text/markdown';

    if (isPlain) {
      const content = rawBody.trim();
      if (!content) throw new Error(`Direct fetch returned empty content for ${rawUrl}`);
      return { url: rawUrl, content };
    }

    const { title, content } = extractTextFromHtml(rawBody);
    if (isBotChallenge(title, content)) {
      throw new Error(`Direct fetch blocked by anti-bot challenge for ${rawUrl}`);
    }
    if (!content) {
      throw new Error(`Direct fetch extracted no text for ${rawUrl}`);
    }
    return { url: rawUrl, title, content };
  }

  throw new Error(`Too many redirects while fetching ${rawUrl}`);
}
