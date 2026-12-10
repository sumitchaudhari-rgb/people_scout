import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissingConfigError } from '@/lib/env';
import {
  getFreePersonById,
  parseFreeQuery,
  searchPeopleViaFreeSources,
  type FetchLike,
} from '@/lib/people/free-search';
import { clearPersonCache, searchPeopleWithFallback } from '@/lib/people/search';

afterEach(() => {
  clearPersonCache();
});

describe('parseFreeQuery', () => {
  it('extracts language, Stack Overflow tag, and GitHub query for "java developer"', () => {
    const parsed = parseFreeQuery('java developer');
    expect(parsed.language).toBe('java');
    expect(parsed.stackOverflowTag).toBe('java');
    expect(parsed.location).toBeUndefined();
    expect(parsed.githubQuery).toBe('java language:java type:user');
  });

  it('extracts location and language for "senior python engineer in Berlin"', () => {
    const parsed = parseFreeQuery('senior python engineer in Berlin');
    expect(parsed.language).toBe('python');
    expect(parsed.stackOverflowTag).toBe('python');
    expect(parsed.location).toBe('Berlin');
    expect(parsed.githubQuery).toBe('python language:python location:Berlin type:user');
  });
});

describe('searchPeopleViaFreeSources', () => {
  it('combines DuckDuckGo LinkedIn, GitHub, and Stack Overflow results into Person records', async () => {
    const mockFetch: FetchLike = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.startsWith('https://html.duckduckgo.com/html/')) {
        const html = `
          <div class="result">
            <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.linkedin.com%2Fin%2Fjane-java-dev">
              Jane Doe - Senior Java Developer - Acme | LinkedIn
            </a>
            <a class="result__snippet">Location: Austin · 10 years of Java &amp; Spring Boot.</a>
          </div>
        `;
        return new Response(html, { status: 200 });
      }

      if (url.startsWith('https://api.github.com/search/users')) {
        return new Response(
          JSON.stringify({
            items: [{ login: 'javaguru', html_url: 'https://github.com/javaguru', avatar_url: 'https://avatars.githubusercontent.com/u/1' }],
          }),
          { status: 200 },
        );
      }

      if (url === 'https://api.github.com/users/javaguru') {
        return new Response(
          JSON.stringify({
            login: 'javaguru',
            name: 'Alex Rivera',
            bio: 'Principal Java & JVM architect',
            company: '@CloudCorp',
            location: 'Seattle, WA',
            avatar_url: 'https://avatars.githubusercontent.com/u/1',
            html_url: 'https://github.com/javaguru',
            followers: 420,
          }),
          { status: 200 },
        );
      }

      if (url.startsWith('https://api.stackexchange.com/2.3/tags/java/top-answerers/all_time')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                score: 15000,
                post_count: 320,
                user: {
                  user_id: 99,
                  display_name: 'Jon Skeet',
                  profile_image: 'https://www.gravatar.com/avatar/99',
                  link: 'https://stackoverflow.com/users/99/jon-skeet',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    const res = await searchPeopleViaFreeSources({ query: 'java developer', mode: 'smart', limit: 10 }, mockFetch);
    expect(res.source).toBe('free-search');
    expect(res.people).toHaveLength(3);
    expect(res.people[0]).toMatchObject({
      id: 'jane-java-dev',
      name: 'Jane Doe',
      title: 'Senior Java Developer',
      company: { name: 'Acme' },
      location: 'Austin',
    });
    expect(res.people[1]).toMatchObject({
      id: 'gh-javaguru',
      name: 'Alex Rivera',
      title: 'Principal Java & JVM architect',
      company: { name: 'CloudCorp' },
      location: 'Seattle, WA',
      followers: 420,
    });
    expect(res.people[2]).toMatchObject({
      id: 'so-99',
      name: 'Jon Skeet',
      title: 'Top java contributor on Stack Overflow',
    });
  });

  it('still returns GitHub and Stack Overflow results if DuckDuckGo returns a CAPTCHA / 202', async () => {
    const mockFetch: FetchLike = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://html.duckduckgo.com/html/')) {
        return new Response('<html>anomaly.js challenge</html>', { status: 202 });
      }
      if (url.startsWith('https://api.github.com/search/users')) {
        return new Response(
          JSON.stringify({ items: [{ login: 'octodev', html_url: 'https://github.com/octodev' }] }),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/users/octodev') {
        return new Response('Rate limited', { status: 403 });
      }
      if (url.startsWith('https://api.stackexchange.com/2.3/tags/')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    const res = await searchPeopleViaFreeSources({ query: 'java developer', mode: 'smart' }, mockFetch);
    expect(res.people).toHaveLength(1);
    expect(res.people[0]).toMatchObject({
      id: 'gh-octodev',
      name: 'octodev',
      title: 'GitHub Developer',
      profileUrl: 'https://github.com/octodev',
    });
  });
});

describe('getFreePersonById', () => {
  it('looks up GitHub and Stack Overflow profiles by prefixed ID', async () => {
    const mockFetch: FetchLike = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.github.com/users/octodev') {
        return new Response(
          JSON.stringify({ login: 'octodev', name: 'Octo Dev', html_url: 'https://github.com/octodev' }),
          { status: 200 },
        );
      }
      if (url === 'https://api.stackexchange.com/2.3/users/99?site=stackoverflow') {
        return new Response(
          JSON.stringify({
            items: [{ user_id: 99, display_name: 'Jon Skeet', link: 'https://stackoverflow.com/users/99', reputation: 1000 }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const gh = await getFreePersonById('gh-octodev', mockFetch);
    expect(gh).toMatchObject({ id: 'gh-octodev', name: 'Octo Dev' });

    const so = await getFreePersonById('so-99', mockFetch);
    expect(so).toMatchObject({ id: 'so-99', name: 'Jon Skeet' });
  });
});

describe('searchPeopleWithFallback free-search integration', () => {
  it('falls back to freeSearch when BRIGHTDATA_API_KEY is missing', async () => {
    const freeSearch = vi.fn(async () => ({
      people: [
        {
          id: 'gh-javadev',
          name: 'Java Dev',
          title: 'Java Developer',
          pastTitles: [],
          pastCompanies: [],
          schools: [],
          educationDetails: [],
          certifications: [],
          languages: ['java'],
        },
      ],
      mode: 'smart' as const,
      query: 'java developer',
      matched: 1,
      coveragePercent: 100,
      source: 'free-search' as const,
      tookMs: 5,
    }));

    const res = await searchPeopleWithFallback(
      { query: 'java developer', mode: 'smart' },
      {
        businessSearch: vi.fn().mockRejectedValue(new MissingConfigError('BRIGHTDATA_API_KEY is not set.')),
        freeSearch,
      },
    );

    expect(freeSearch).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('free-search');
    expect(res.people[0]?.id).toBe('gh-javadev');
  });
});
