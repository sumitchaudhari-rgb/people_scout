import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import { BusinessSearchError } from '@/lib/brightdata/business-search';
import {
  buildWebPeopleQueries,
  clearPersonCache,
  extractLinkedInId,
  getPersonByIdWithFallback,
  parseLinkedInSerpResult,
  searchPeopleWithFallback,
  type WebSearchClient,
} from '@/lib/people/search';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
};

afterEach(() => {
  clearPersonCache();
});

describe('extractLinkedInId and parseLinkedInSerpResult', () => {
  it('extracts valid LinkedIn /in/ profile slugs and ignores non-profile URLs', () => {
    expect(extractLinkedInId('https://www.linkedin.com/in/jane-doe-123/')).toBe('jane-doe-123');
    expect(extractLinkedInId('https://in.linkedin.com/in/rahul-sharma/en')).toBe('rahul-sharma');
    expect(extractLinkedInId('https://www.linkedin.com/jobs/view/123')).toBeUndefined();
    expect(extractLinkedInId('https://www.linkedin.com/company/acme')).toBeUndefined();
    expect(extractLinkedInId('https://github.com/jane-doe')).toBeUndefined();
  });

  it('parses LinkedIn SERP titles and snippets into Person records', () => {
    const person = parseLinkedInSerpResult({
      url: 'https://www.linkedin.com/in/alex-kumar-42',
      title: 'Alex Kumar - Senior Java Developer - FinTech Corp | LinkedIn',
      description: 'Location: Bengaluru · 8+ years building Spring Boot microservices.',
    });
    expect(person).toMatchObject({
      id: 'alex-kumar-42',
      name: 'Alex Kumar',
      title: 'Senior Java Developer',
      company: { name: 'FinTech Corp' },
      location: 'Bengaluru',
      profileUrl: 'https://www.linkedin.com/in/alex-kumar-42',
    });

    const atFormat = parseLinkedInSerpResult({
      url: 'https://uk.linkedin.com/in/priya-nair',
      title: 'Priya Nair - Staff Engineer at CloudScale | LinkedIn',
    });
    expect(atFormat).toMatchObject({
      id: 'priya-nair',
      name: 'Priya Nair',
      title: 'Staff Engineer',
      company: { name: 'CloudScale' },
    });
  });

  it('builds profile-targeted queries for plain text and direct LinkedIn URLs', () => {
    expect(buildWebPeopleQueries('java developer')).toEqual([
      'site:linkedin.com/in java developer',
    ]);
    expect(buildWebPeopleQueries('https://www.linkedin.com/in/satyanadella/')).toEqual([
      'site:linkedin.com/in/satyanadella',
    ]);
  });
});

describe('searchPeopleWithFallback', () => {
  it('does not fall back on 401 invalid key errors', async () => {
    const connectWeb = vi.fn();
    await expect(
      searchPeopleWithFallback(
        { query: 'java developer', mode: 'smart' },
        {
          businessSearch: vi.fn().mockRejectedValue(new BusinessSearchError('Invalid token', 401)),
          connectWeb,
        },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(connectWeb).not.toHaveBeenCalled();
  });

  it('falls back to MCP search and LLM ranking on 403 and caches results', async () => {
    const webClient: WebSearchClient = {
      search: vi.fn(async () => [
        {
          url: 'https://www.linkedin.com/in/alex-kumar-42/',
          title: 'Alex Kumar - Senior Java Developer - FinTech Corp | LinkedIn',
          description: 'Java and Spring Boot architect.',
        },
        {
          url: 'https://www.linkedin.com/jobs/java-developer',
          title: 'Java Developer Jobs | LinkedIn',
        },
        {
          url: 'https://www.linkedin.com/in/maya-lin',
          title: 'Maya Lin - Java Backend Engineer at PaymentsCo | LinkedIn',
          description: 'Location: Singapore · Kafka and Java 21.',
        },
      ]),
      close: vi.fn(async () => undefined),
    };

    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              people: [
                {
                  id: 'maya-lin',
                  name: 'Maya Lin',
                  title: 'Java Backend Engineer',
                  companyName: 'PaymentsCo',
                  location: 'Singapore',
                  about: 'Works on Kafka and Java 21 backend services.',
                  pastCompanies: [],
                  schools: [],
                },
                {
                  id: 'alex-kumar-42',
                  name: 'Alex Kumar',
                  title: 'Senior Java Developer',
                  companyName: 'FinTech Corp',
                  about: 'Java and Spring Boot architect.',
                  pastCompanies: [],
                  schools: [],
                },
                {
                  id: 'hallucinated-id',
                  name: 'Fake Person',
                  pastCompanies: [],
                  schools: [],
                },
              ],
            }),
          },
        ],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      }),
    });

    const response = await searchPeopleWithFallback(
      { query: 'java developer', mode: 'smart' },
      {
        businessSearch: vi.fn().mockRejectedValue(new BusinessSearchError('Access denied', 403)),
        connectWeb: async () => webClient,
        getModel: () => model,
      },
    );

    expect(response.source).toBe('web-search');
    expect(response.people.map((p) => p.id)).toEqual(['maya-lin', 'alex-kumar-42']);
    expect(response.people[0].profileUrl).toBe('https://www.linkedin.com/in/maya-lin');
    expect(webClient.close).toHaveBeenCalledTimes(1);

    // Cached person resolves without another search call.
    const lookupWeb = vi.fn();
    const cached = await getPersonByIdWithFallback('maya-lin', {
      businessLookup: vi.fn().mockRejectedValue(new BusinessSearchError('Access denied', 403)),
      connectWeb: lookupWeb,
    });
    expect(cached?.name).toBe('Maya Lin');
    expect(lookupWeb).not.toHaveBeenCalled();
  });

  it('falls back to deterministic SERP parsing when LLM fails', async () => {
    const webClient: WebSearchClient = {
      search: vi.fn(async () => [
        {
          url: 'https://www.linkedin.com/in/sam-patel',
          title: 'Sam Patel - Java Developer - CloudTech | LinkedIn',
          description: 'Location: London · Building distributed Java services.',
        },
      ]),
      close: vi.fn(async () => undefined),
    };
    const brokenModel = new MockLanguageModelV3({
      doGenerate: async () => {
        throw new Error('rate limit');
      },
    });

    const response = await searchPeopleWithFallback(
      { query: 'java developer', mode: 'smart' },
      {
        businessSearch: vi.fn().mockRejectedValue(new BusinessSearchError('Access denied', 403)),
        connectWeb: async () => webClient,
        getModel: () => brokenModel,
      },
    );

    expect(response.people).toHaveLength(1);
    expect(response.people[0]).toMatchObject({
      id: 'sam-patel',
      name: 'Sam Patel',
      title: 'Java Developer',
      company: { name: 'CloudTech' },
    });
  });
});

describe('getPersonByIdWithFallback', () => {
  it('queries MCP on cache miss when Business Search returns 403', async () => {
    const webClient: WebSearchClient = {
      search: vi.fn(async () => [
        {
          url: 'https://www.linkedin.com/in/elena-rostova',
          title: 'Elena Rostova - Principal Java Engineer | LinkedIn',
          description: 'Distributed systems.',
        },
      ]),
      close: vi.fn(async () => undefined),
    };

    const person = await getPersonByIdWithFallback('elena-rostova', {
      businessLookup: vi.fn().mockRejectedValue(new BusinessSearchError('Access denied', 403)),
      connectWeb: async () => webClient,
    });

    expect(person).toMatchObject({ id: 'elena-rostova', name: 'Elena Rostova' });
    expect(webClient.search).toHaveBeenCalledWith('site:linkedin.com/in/elena-rostova', undefined);
  });
});
