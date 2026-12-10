import type http from 'node:http';
import { PassThrough } from 'node:stream';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractTextFromHtml,
  fetchPageDirect,
  isDisallowedHost,
  type DirectHttpResponse,
  type DirectRequestFn,
} from '@/lib/research/direct-fetch';
import { createResilientResearchSession, type WebSearchProviderSession } from '@/providers/search-provider';

afterEach(() => {
  vi.restoreAllMocks();
});

function fakeResponse(
  statusCode: number,
  headers: http.IncomingHttpHeaders,
  body: string | Buffer = '',
): DirectHttpResponse {
  const stream = new PassThrough();
  const res = Object.assign(stream, { statusCode, headers });
  queueMicrotask(() => {
    if (body.length > 0) stream.write(body);
    stream.end();
  });
  return res;
}

describe('isDisallowedHost', () => {
  it('blocks loopback, private IPv4/IPv6, link-local, and local domains', () => {
    expect(isDisallowedHost('localhost')).toBe(true);
    expect(isDisallowedHost('127.0.0.1')).toBe(true);
    expect(isDisallowedHost('10.0.0.5')).toBe(true);
    expect(isDisallowedHost('169.254.169.254')).toBe(true);
    expect(isDisallowedHost('192.168.1.1')).toBe(true);
    expect(isDisallowedHost('[::1]')).toBe(true);
    expect(isDisallowedHost('[::ffff:7f00:1]')).toBe(true);
    expect(isDisallowedHost('www.hertie-school.org')).toBe(false);
  });
});

describe('extractTextFromHtml', () => {
  it('extracts title and readable main content without script or style noise', () => {
    const html = `<!doctype html><html><head><title>CV Book | Hertie School</title>
      <style>.nav{display:none}</style><script>window.__x = 1;</script></head>
      <body><nav>Menu</nav><main><h1>Shruti Kakade</h1>
      <p>${'Data Science for Public Policy graduate specializing in Digital Governance. '.repeat(4)}</p>
      </main></body></html>`;

    const extracted = extractTextFromHtml(html);
    expect(extracted.title).toBe('CV Book | Hertie School');
    expect(extracted.content).toContain('Shruti Kakade');
    expect(extracted.content).not.toContain('window.__x');
    expect(extracted.content).not.toContain('.nav');
  });
});

describe('fetchPageDirect', () => {
  it('passes an enlarged maxHeaderSize (256 KiB) and extracts page text', async () => {
    const html = `<!doctype html><html><head><title>CV Book | Hertie School</title></head>
      <body><main><h1>Shruti Kakade</h1><p>${'Responsible AI and Governance researcher. '.repeat(8)}</p></main></body></html>`;

    const requestImpl = vi.fn<DirectRequestFn>(async () =>
      fakeResponse(
        200,
        {
          'content-type': 'text/html; charset=utf-8',
          'x-typo3-cache-tags': 'pageId_7435 '.repeat(750),
        },
        html,
      ),
    );

    const target = 'https://www.hertie-school.org/en/cv-books/cv-book-2025-detail/student/kakade-828';
    const page = await fetchPageDirect(target, undefined, { requestImpl });

    expect(requestImpl).toHaveBeenCalledTimes(1);
    expect(requestImpl.mock.calls[0][1]).toBe(262_144);
    expect(page.url).toBe(target);
    expect(page.title).toBe('CV Book | Hertie School');
    expect(page.content).toContain('Shruti Kakade');
    expect(page.content).toContain('Responsible AI and Governance researcher.');
  });

  it('decompresses gzip responses and follows safe redirects', async () => {
    const html = `<html><head><title>Profile</title></head><body><main><p>${'Compressed profile text. '.repeat(12)}</p></main></body></html>`;
    const requestImpl = vi.fn(async (target: URL) => {
      if (target.pathname === '/start') {
        return fakeResponse(302, { location: '/final' });
      }
      return fakeResponse(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' }, zlib.gzipSync(html));
    });

    const page = await fetchPageDirect('https://example.com/start', undefined, { requestImpl });
    expect(requestImpl).toHaveBeenCalledTimes(2);
    expect(page.title).toBe('Profile');
    expect(page.content).toContain('Compressed profile text.');
  });

  it('rejects private/loopback URLs, disallowed redirects, HTTP errors, and bot challenges', async () => {
    await expect(fetchPageDirect('http://127.0.0.1:8080/test')).rejects.toThrow(/private or local host/i);

    const redirectToPrivate = vi.fn(async () =>
      fakeResponse(302, { location: 'http://169.254.169.254/latest/meta-data/' }),
    );
    await expect(fetchPageDirect('https://example.com/r', undefined, { requestImpl: redirectToPrivate })).rejects.toThrow(
      /private or local host/i,
    );

    const notFound = vi.fn(async () => fakeResponse(404, { 'content-type': 'text/plain' }, 'Not found'));
    await expect(fetchPageDirect('https://example.com/404', undefined, { requestImpl: notFound })).rejects.toThrow(/HTTP 404/);

    const challenge = vi.fn(async () =>
      fakeResponse(
        200,
        { 'content-type': 'text/html' },
        '<html><head><title>Just a moment...</title></head><body>Enable JavaScript and cookies to continue</body></html>',
      ),
    );
    await expect(fetchPageDirect('https://example.com/cf', undefined, { requestImpl: challenge })).rejects.toThrow(
      /anti-bot challenge/i,
    );
  });
});

describe('createResilientResearchSession', () => {
  function makeSession(overrides: Partial<WebSearchProviderSession> = {}): WebSearchProviderSession {
    return {
      search: vi.fn(async () => []),
      fetchPage: vi.fn(async (url) => ({ url, content: 'primary' })),
      close: vi.fn(async () => undefined),
      ...overrides,
    };
  }

  it('falls back to secondary provider and then directFetch when primary fetchPage fails', async () => {
    const primary = makeSession({
      fetchPage: vi.fn().mockRejectedValue(
        new Error('Fetch failed: https://example.com could not be fetched. Details: Crawler error: Parse Error: Header overflow'),
      ),
    });
    const secondary = makeSession({
      fetchPage: vi.fn(async (url) => ({ url, title: 'Tavily', content: 'from tavily' })),
    });
    const directFetch = vi.fn(async (url: string) => ({ url, title: 'Direct', content: 'from direct' }));

    const session = createResilientResearchSession({ primary, secondary, directFetch });
    const first = await session.fetchPage('https://example.com/a');
    expect(first.content).toBe('from tavily');
    expect(directFetch).not.toHaveBeenCalled();

    // When secondary also fails, directFetch succeeds.
    (secondary.fetchPage as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('tavily down'));
    const second = await session.fetchPage('https://example.com/b');
    expect(second.content).toBe('from direct');
  });

  it('falls back directly when no secondary provider is configured and rethrows primary error if all fail', async () => {
    const primaryError = new Error('Crawler error: Parse Error: Header overflow');
    const primary = makeSession({ fetchPage: vi.fn().mockRejectedValue(primaryError) });
    const directFetch = vi.fn().mockRejectedValue(new Error('Direct fetch failed'));

    const session = createResilientResearchSession({ primary, directFetch });
    await expect(session.fetchPage('https://example.com/c')).rejects.toThrow(primaryError.message);
  });

  it('does not trigger fallbacks when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const primary = makeSession({ fetchPage: vi.fn().mockRejectedValue(new Error('Aborted')) });
    const secondary = makeSession();
    const directFetch = vi.fn();

    const session = createResilientResearchSession({ primary, secondary, directFetch });
    await expect(session.fetchPage('https://example.com/d', controller.signal)).rejects.toThrow('Aborted');
    expect(secondary.fetchPage).not.toHaveBeenCalled();
    expect(directFetch).not.toHaveBeenCalled();
  });
});
