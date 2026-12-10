import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import { DefaultFreePeopleAdapter, DefaultWebResearchAdapter } from '@/adapters/web-search-adapter';
import { HistoryController } from '@/controllers/history-controller';
import { PersonController } from '@/controllers/person-controller';
import { ResearchController } from '@/controllers/research-controller';
import { SearchController } from '@/controllers/search-controller';
import { StatusController } from '@/controllers/status-controller';
import { createDatabase } from '@/db/database';
import { PersonRepository } from '@/repositories/person-repository';
import { ReportRepository } from '@/repositories/report-repository';
import { SearchRepository } from '@/repositories/search-repository';
import { HistoryService } from '@/services/history-service';
import { LlmService } from '@/services/llm-service';
import { PeopleService } from '@/services/people-service';
import { ResearchService } from '@/services/research-service';
import { StatusService } from '@/services/status-service';
import { normalizePerson } from '@/lib/people/normalize';
import { parseEvents } from '@/lib/research/events';
import type { Person } from '@/lib/people/types';

function createTestStack() {
  const db = createDatabase(':memory:');
  const getDb = () => db;

  const personRepo = new PersonRepository(getDb);
  const searchRepo = new SearchRepository(getDb);
  const reportRepo = new ReportRepository(getDb);

  const samplePerson: Person = normalizePerson({
    bright_id: 'ada-lovelace',
    data: {
      linkedin_person_id: 'ada-lovelace',
      name: 'Ada Lovelace',
      current_title: 'Principal Systems Architect',
      current_company_name: 'Analytical Engines',
      location: 'London, UK',
      about: 'Pioneer of symbolic computation and distributed algorithms.',
    },
  })!;

  const directoryAdapter = {
    isConfigured: () => true,
    search: vi.fn(async ({ query, mode }: { query: string; mode: 'instant' | 'smart' }) => ({
      people: [samplePerson],
      mode,
      query,
      matched: 1,
      coveragePercent: 100,
      tookMs: 5,
    })),
    getById: vi.fn(async (id: string) => (id === 'ada-lovelace' ? samplePerson : null)),
  };

  const webAdapter = new DefaultWebResearchAdapter();
  vi.spyOn(webAdapter, 'hasPrimaryBackend').mockReturnValue(true);
  vi.spyOn(webAdapter, 'connect').mockResolvedValue({
    search: vi.fn(async () => [
      {
        url: 'https://example.com/ada-profile',
        title: 'Ada Lovelace Keynote',
        description: 'Keynote on Analytical Engines.',
      },
    ]),
    fetchPage: vi.fn(async (url: string) => ({
      url,
      title: 'Ada Lovelace Keynote',
      content: 'Ada Lovelace presented analytical engine architectures at Analytical Engines in London. '.repeat(6),
    })),
    close: vi.fn(async () => undefined),
  });

  const mockModel = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            samePerson: 'yes',
            reason: 'Matches name, role, and company.',
            summary: 'Presented analytical engine work in London.',
            facts: ['Presented at Analytical Engines in London.'],
          }),
        },
      ],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 10, text: 10, reasoning: undefined },
      },
      warnings: [],
    }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'text-start', id: '1' });
          controller.enqueue({ type: 'text-delta', id: '1', delta: 'Ada Lovelace leads systems architecture [1].' });
          controller.enqueue({ type: 'text-end', id: '1' });
          controller.enqueue({
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 10, text: 10, reasoning: undefined },
            },
          });
          controller.close();
        },
      }),
    }),
  });

  const llmAdapter = {
    getConfig: () => ({
      provider: 'openai',
      model: 'gpt-4o-mini',
      keyVar: 'OPENAI_API_KEY',
      configured: true,
    }),
    getModel: () => ({
      model: mockModel,
      config: {
        provider: 'openai',
        model: 'gpt-4o-mini',
        keyVar: 'OPENAI_API_KEY',
        configured: true,
      },
    }),
  };

  const llmService = new LlmService(llmAdapter);
  const historyService = new HistoryService(searchRepo, reportRepo);
  const peopleService = new PeopleService(
    personRepo,
    searchRepo,
    directoryAdapter,
    webAdapter,
    new DefaultFreePeopleAdapter(),
    llmService,
    historyService,
  );
  const researchService = new ResearchService(peopleService, llmService, historyService, webAdapter);
  const statusService = new StatusService(llmService, webAdapter);

  return {
    db,
    personRepo,
    searchRepo,
    reportRepo,
    searchController: new SearchController(peopleService),
    personController: new PersonController(peopleService),
    researchController: new ResearchController(researchService),
    historyController: new HistoryController(historyService),
    statusController: new StatusController(statusService),
  };
}

let openDbs: Array<{ close: () => void }> = [];

afterEach(() => {
  for (const db of openDbs) db.close();
  openDbs = [];
  vi.restoreAllMocks();
});

describe('Layered architecture (Controller -> Service -> Adapter / Repository -> Database)', () => {
  it('persists people and search history via SearchController -> PeopleService -> Repositories -> SQLite', async () => {
    const stack = createTestStack();
    openDbs.push(stack.db);

    const badRes = await stack.searchController.handlePost(
      new Request('http://localhost/api/search', {
        method: 'POST',
        body: JSON.stringify({ query: 'a' }),
      }),
    );
    expect(badRes.status).toBe(400);

    const okRes = await stack.searchController.handlePost(
      new Request('http://localhost/api/search', {
        method: 'POST',
        body: JSON.stringify({ query: 'Ada Lovelace', mode: 'smart' }),
      }),
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.people).toHaveLength(1);
    expect(body.people[0].id).toBe('ada-lovelace');

    // Person saved in PersonRepository
    expect(stack.personRepo.findById('ADA-LOVELACE')?.name).toBe('Ada Lovelace');

    // History returned by HistoryController
    const histRes = stack.historyController.handleGet(new Request('http://localhost/api/history'));
    const histBody = await histRes.json();
    expect(histBody.searches).toHaveLength(1);
    expect(histBody.searches[0]).toMatchObject({ query: 'Ada Lovelace', mode: 'smart', count: 1 });
  });

  it('serves PersonController lookups and StatusController checks', async () => {
    const stack = createTestStack();
    openDbs.push(stack.db);

    const invalidRes = await stack.personController.handleGet('invalid id!!');
    expect(invalidRes.status).toBe(400);

    const notFoundRes = await stack.personController.handleGet('unknown-person');
    expect(notFoundRes.status).toBe(404);

    const okRes = await stack.personController.handleGet('ada-lovelace');
    expect(okRes.status).toBe(200);
    const { person } = await okRes.json();
    expect(person.name).toBe('Ada Lovelace');

    const statusRes = stack.statusController.handleGet();
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      search: { configured: true, freeSearch: false },
      research: { configured: true, model: 'openai/gpt-4o-mini', problem: undefined },
    });
  });

  it('streams research via ResearchController and persists the report in SQLite', async () => {
    const stack = createTestStack();
    openDbs.push(stack.db);

    const res = await stack.researchController.handlePost(
      new Request('http://localhost/api/research', {
        method: 'POST',
        body: JSON.stringify({ personId: 'ada-lovelace' }),
      }),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    const { events } = parseEvents(text);
    const done = events.find((e) => e.type === 'done');
    expect(done).toBeDefined();

    // Report is persisted in ReportRepository and exposed via HistoryController
    const reportRes = stack.historyController.handleGet(
      new Request('http://localhost/api/history?personId=ada-lovelace'),
    );
    expect(reportRes.status).toBe(200);
    const reportBody = await reportRes.json();
    expect(reportBody.report).toMatchObject({
      personId: 'ada-lovelace',
      name: 'Ada Lovelace',
      model: 'openai/gpt-4o-mini',
    });

    const delRes = stack.historyController.handleDelete(
      new Request('http://localhost/api/history?kind=reports', { method: 'DELETE' }),
    );
    expect(delRes.status).toBe(200);
    expect(stack.reportRepo.list()).toEqual([]);
  });
});
