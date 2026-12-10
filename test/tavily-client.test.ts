import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasTavilyApiKey, TavilyClient } from '@/lib/tavily/client';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('TavilyClient', () => {
  it('detects whether TAVILY_API_KEY is configured', () => {
    vi.stubEnv('TAVILY_API_KEY', '');
    expect(hasTavilyApiKey()).toBe(false);
    vi.stubEnv('TAVILY_API_KEY', 'tvly-test');
    expect(hasTavilyApiKey()).toBe(true);
  });

  it('calls Tavily /search and cleans returned URLs', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              url: 'https://www.linkedin.com/in/jane-doe?utm_source=tavily',
              title: 'Jane Doe - Java Developer | LinkedIn',
              content: 'Java 21 and Spring Boot.',
            },
            {
              url: 'javascript:alert(1)',
              title: 'Bad link',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const client = new TavilyClient('tvly-test', fetchImpl);
    const results = await client.search('site:linkedin.com/in java developer');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.tavily.com/search');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tvly-test');
    expect(results).toEqual([
      {
        url: 'https://www.linkedin.com/in/jane-doe',
        title: 'Jane Doe - Java Developer | LinkedIn',
        description: 'Java 21 and Spring Boot.',
      },
    ]);
  });

  it('calls Tavily /extract and returns markdown content', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              url: 'https://example.com/bio',
              title: 'Jane Bio',
              raw_content: '# Jane Doe\nStaff Java engineer.',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const client = new TavilyClient('tvly-test', fetchImpl);
    const page = await client.fetchPage('https://example.com/bio');
    expect(page).toEqual({
      url: 'https://example.com/bio',
      title: 'Jane Bio',
      content: '# Jane Doe\nStaff Java engineer.',
    });
  });

  it('surfaces API error details cleanly', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: { error: 'Unauthorized: invalid API key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const client = new TavilyClient('tvly-bad', fetchImpl);
    await expect(client.search('java developer')).rejects.toThrow(/Unauthorized: invalid API key/);
  });
});
