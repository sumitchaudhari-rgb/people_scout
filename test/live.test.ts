/**
 * Live checks against the real Bright Data APIs. Skipped unless LIVE_TESTS=1
 * and BRIGHTDATA_API_KEY are set; each run spends a few searches and fetches.
 *   LIVE_TESTS=1 BRIGHTDATA_API_KEY=... npm test -- test/live.test.ts
 * The research step uses a mock LLM, so no LLM key is needed.
 */
import { describe, expect, it } from 'vitest';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { getPersonById, searchPeople } from '@/lib/brightdata/business-search';
import { BrightDataMcp } from '@/lib/brightdata/mcp';
import type { ResearchEvent } from '@/lib/research/events';
import { runResearch } from '@/lib/research/pipeline';

const live = process.env.LIVE_TESTS === '1' && Boolean(process.env.BRIGHTDATA_API_KEY);
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

describe.skipIf(!live)('live Bright Data APIs', () => {
  it('searches people in Smart and Instant mode', async () => {
    const smart = await searchPeople({ query: 'CEO of Microsoft', mode: 'smart' });
    expect(smart.people.length).toBeGreaterThan(0);
    expect(smart.people.length).toBeLessThanOrEqual(10);
    const instant = await searchPeople({ query: 'data engineers in London', mode: 'instant', limit: 20 });
    expect(instant.people.length).toBe(20);
    expect(instant.people.every((person) => person.id && person.name)).toBe(true);
  }, 60_000);

  it('looks up a profile by ID', async () => {
    const person = await getPersonById('satyanadella');
    expect(person?.name).toBe('Satya Nadella');
    expect(person?.company?.name).toMatch(/Microsoft/);
  }, 30_000);

  it('searches and fetches the web through the hosted MCP', async () => {
    const mcp = await BrightDataMcp.connect();
    try {
      const results = await mcp.search('"Satya Nadella" Microsoft');
      expect(results.length).toBeGreaterThan(3);
      const target = results.find((result) => result.url.includes('wikipedia.org')) ?? results[0];
      const page = await mcp.fetchPage(target.url);
      expect(page.content.length).toBeGreaterThan(500);
      expect(page.content).not.toContain('UNTRUSTED_');
    } finally {
      await mcp.close();
    }
  }, 120_000);

  it('runs the full research pipeline on live data', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({ samePerson: 'yes', reason: 'ok', summary: 'A summary.', facts: ['A fact'] }),
          },
        ],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      }),
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: 'Report [1].' },
          { type: 'text-end', id: 't' },
          { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
        ]),
      }),
    });
    const mcp = await BrightDataMcp.connect();
    const events: ResearchEvent[] = [];
    try {
      await runResearch('satyanadella', { lookup: getPersonById, web: mcp, model, modelLabel: 'mock' }, (event) =>
        events.push(event),
      );
    } finally {
      await mcp.close();
    }
    const done = events.find((event) => event.type === 'done');
    expect(done, JSON.stringify(events.filter((event) => event.type !== 'delta'), null, 1)).toBeDefined();
    if (done?.type === 'done') {
      expect(done.sources.filter((source) => source.status === 'kept').length).toBeGreaterThan(0);
      console.log(
        done.sources.map((source) => `${source.status.padEnd(8)} ${source.ref ?? '-'} ${source.url}`).join('\n'),
        `\n${done.durationMs}ms`,
      );
    }
  }, 240_000);
});
