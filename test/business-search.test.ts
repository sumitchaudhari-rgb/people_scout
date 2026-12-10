import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessSearchError, getPersonById, searchPeople } from '@/lib/brightdata/business-search';
import { sampleDoc } from './fixtures';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const ok = {
  req_id: 'r1',
  meta: { coverage_percent: 100, matched: 42, offset: 0, limit: 10 },
  documents: [sampleDoc, sampleDoc, { bright_id: 'b2', data: { name: 'No id' } }],
};

beforeEach(() => {
  vi.stubEnv('BRIGHTDATA_API_KEY', ' test-key\r');
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('searchPeople', () => {
  it('sends a Smart request capped at 10 and normalizes the response', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(200, ok));
    const result = await searchPeople({ query: '  AI engineers in Israel ', mode: 'smart', limit: 50, fetchImpl });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.brightdata.com/search/people');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ mode: 'smart', query: 'AI engineers in Israel', limit: 10 });
    expect(body.view.fields).toContain('linkedin_person_id');

    // Duplicates and records without an ID are dropped.
    expect(result.people).toHaveLength(1);
    expect(result).toMatchObject({ matched: 42, coveragePercent: 100, reqId: 'r1', mode: 'smart' });
  });

  it('does not retry a 400', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(400, { error: 'request: "query" must be a string' }));
    await expect(searchPeople({ query: 'x x', mode: 'instant', fetchImpl })).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 after Retry-After, then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, { error: 'rate limited' }, { 'retry-after': '1' }))
      .mockResolvedValueOnce(jsonResponse(200, ok));
    const result = await searchPeople({ query: 'x x', mode: 'instant', fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.people).toHaveLength(1);
  });

  it('gives up after bounded retries on 5xx', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(504, { error: 'timeout' }));
    await expect(searchPeople({ query: 'x x', mode: 'instant', fetchImpl })).rejects.toBeInstanceOf(BusinessSearchError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('stops retrying a repeated backend_search_failed', async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async () => jsonResponse(500, { error: 'failed', error_code: 'backend_search_failed' }));
    await expect(searchPeople({ query: 'x x', mode: 'instant', fetchImpl })).rejects.toMatchObject({
      code: 'backend_search_failed',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('explains auth and access errors', () => {
    expect(new BusinessSearchError('Invalid token', 401).userMessage).toMatch(/BRIGHTDATA_API_KEY/);
    expect(new BusinessSearchError('nope', 403).userMessage).toMatch(/Business Search access/);
  });

  it('fails clearly when the key is missing', async () => {
    vi.stubEnv('BRIGHTDATA_API_KEY', '');
    await expect(searchPeople({ query: 'x x', mode: 'smart', fetchImpl: vi.fn() })).rejects.toThrow(/BRIGHTDATA_API_KEY/);
  });
});

describe('getPersonById', () => {
  it('runs a Ludicrous equals lookup', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(200, ok));
    const person = await getPersonById('jane-example-123', fetchImpl);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).toMatchObject({
      mode: 'ludicrous',
      query: { equals: { linkedin_person_id: 'jane-example-123' } },
      limit: 1,
    });
    expect(person?.name).toBe('Jane Example');
  });

  it('returns null when nothing matches', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(200, { ...ok, documents: [] }));
    expect(await getPersonById('nobody-here', fetchImpl)).toBeNull();
  });
});
