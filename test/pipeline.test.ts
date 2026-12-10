import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { normalizePerson } from '@/lib/people/normalize';
import type { ResearchEvent } from '@/lib/research/events';
import { buildQueries, formatFetchError, isSkippedDomain, mergeResults, runResearch, type WebClient } from '@/lib/research/pipeline';
import { sampleDoc } from './fixtures';

const person = normalizePerson(sampleDoc)!;
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
};

/** Mock model: page analysis answers by URL, the report streams in two chunks. */
function mockModel(verdicts: Record<string, 'yes' | 'no' | 'unclear'>) {
  return new MockLanguageModelV3({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      const url = Object.keys(verdicts).find((key) => prompt.includes(key)) ?? '';
      const verdict = verdicts[url] ?? 'no';
      const text = JSON.stringify({
        samePerson: verdict,
        reason: verdict === 'yes' ? 'Same employer and role.' : 'Different person.',
        summary: verdict === 'yes' ? `Summary of ${url}` : '',
        facts: verdict === 'yes' ? ['Gave a talk'] : [],
      });
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      };
    },
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: '## Summary\nJane builds ML systems [1]' },
        { type: 'text-delta', id: 't1', delta: ' and spoke at a meetup [2].' },
        { type: 'text-end', id: 't1' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
      ]),
    }),
  });
}

const PAGE_TEXT = 'Jane Example, Staff ML Engineer at ExampleCorp, '.repeat(10);

function fakeWeb(overrides: Partial<WebClient> = {}): WebClient {
  return {
    search: vi.fn(async (query: string) =>
      query.includes('ExampleCorp')
        ? [
            { url: 'https://blog.example.com/jane', title: 'Jane on retrieval' },
            { url: 'https://www.linkedin.com/in/jane', title: 'Profile' },
            { url: 'https://other.example.com/jane-namesake', title: 'Another Jane' },
          ]
        : [
            { url: 'https://blog.example.com/jane/', title: 'Duplicate with slash' },
            { url: 'https://meetup.example.com/talk', title: 'Meetup talk' },
            { url: 'https://broken.example.com', title: 'Broken' },
          ],
    ),
    fetchPage: vi.fn(async (url: string) => {
      if (url.includes('broken')) throw new Error('timeout');
      return { url, title: `Title of ${url}`, content: `${PAGE_TEXT} ${url}` };
    }),
    ...overrides,
  };
}

async function collect(deps: Parameters<typeof runResearch>[1]) {
  const events: ResearchEvent[] = [];
  await runResearch(person.id, deps, (event) => events.push(event));
  return events;
}

describe('query building and filtering', () => {
  it('builds name+company and name+title queries', () => {
    expect(buildQueries(person)).toEqual(['"Jane Example" "ExampleCorp"', '"Jane Example" Staff ML Engineer']);
  });

  it('falls back to the name alone', () => {
    expect(buildQueries({ ...person, company: undefined, title: undefined, city: undefined, location: undefined })).toEqual([
      '"Jane Example"',
    ]);
  });

  it('skips social profiles and dedupes across lists', () => {
    expect(isSkippedDomain('https://uk.linkedin.com/in/x')).toBe(true);
    expect(isSkippedDomain('https://linkedin.com.evil.example/x')).toBe(false);
    const merged = mergeResults(
      [
        [{ url: 'https://a.com/x' }, { url: 'https://x.com/jane' }],
        [{ url: 'https://www.a.com/x/' }, { url: 'https://b.com' }],
      ],
      10,
    );
    expect(merged.map((item) => item.url)).toEqual(['https://a.com/x', 'https://b.com']);
  });
});

describe('runResearch', () => {
  it('keeps pages about the person, cites them in order and streams the report', async () => {
    const events = await collect({
      lookup: async () => person,
      web: fakeWeb(),
      model: mockModel({
        'https://blog.example.com/jane': 'yes',
        'https://meetup.example.com/talk': 'yes',
        'https://other.example.com/jane-namesake': 'no',
      }),
      modelLabel: 'mock/model',
    });

    const done = events.find((event) => event.type === 'done');
    expect(done).toBeDefined();
    if (done?.type !== 'done') return;

    expect(done.report).toBe('## Summary\nJane builds ML systems [1] and spoke at a meetup [2].');
    const byUrl = Object.fromEntries(done.sources.map((source) => [source.url, source]));
    expect(byUrl['https://blog.example.com/jane']).toMatchObject({ status: 'kept', ref: 1 });
    expect(byUrl['https://meetup.example.com/talk']).toMatchObject({ status: 'kept', ref: 2 });
    expect(byUrl['https://other.example.com/jane-namesake']).toMatchObject({ status: 'dropped' });
    expect(byUrl['https://broken.example.com']).toMatchObject({ status: 'failed' });
    expect(byUrl['https://www.linkedin.com/in/jane']).toBeUndefined();

    const deltas = events.filter((event) => event.type === 'delta');
    expect(deltas).toHaveLength(2);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('still writes a brief when web search fails', async () => {
    const web = fakeWeb({ search: vi.fn().mockRejectedValue(new Error('Search failed')) });
    const events = await collect({ lookup: async () => person, web, model: mockModel({}), modelLabel: 'mock/model' });
    const searchDone = events.find((event) => event.type === 'step' && event.step === 'search' && event.state === 'done');
    expect(searchDone).toMatchObject({ detail: expect.stringContaining('Web search failed') });
    expect(events.some((event) => event.type === 'step' && event.step === 'fetch' && event.state === 'skipped')).toBe(true);
    expect(events.at(-1)?.type).toBe('done');
    expect(web.fetchPage).not.toHaveBeenCalled();
  });

  it('reports a missing profile as an error event', async () => {
    const events = await collect({ lookup: async () => null, web: fakeWeb(), model: mockModel({}), modelLabel: 'm' });
    expect(events.at(-1)).toMatchObject({ type: 'error' });
  });

  it('extracts concise Details from long Bright Data fetch errors', () => {
    const msg =
      'Fetch failed: https://www.hertie-school.org/en/cv-books/cv-book-2025-detail/student/kakade-828 could not be fetched. Read the details. Retry once. Details: Crawler error: Parse Error: Header overflow';
    expect(formatFetchError(new Error(msg))).toBe('Crawler error: Parse Error: Header overflow');
    expect(formatFetchError(new Error('timeout'))).toBe('timeout');
  });
});
