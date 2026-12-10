import 'server-only';
import type { WebResult } from '@/lib/brightdata/mcp';
import { readEnv } from '@/lib/env';
import { parseLinkedInSerpResult } from '@/lib/people/linkedin-serp';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';

const REQUEST_TIMEOUT_MS = 12_000;
const SMART_LIMIT = 10;
const INSTANT_LIMIT = 20;

export type FetchLike = typeof fetch;

const KNOWN_LANGUAGES = new Set([
  'java',
  'python',
  'javascript',
  'typescript',
  'go',
  'golang',
  'rust',
  'c++',
  'c#',
  'kotlin',
  'ruby',
  'php',
  'swift',
  'scala',
  'dart',
  'sql',
]);

const STACK_OVERFLOW_TAG_MAP: Record<string, string> = {
  java: 'java',
  python: 'python',
  javascript: 'javascript',
  typescript: 'typescript',
  go: 'go',
  golang: 'go',
  rust: 'rust',
  'c++': 'c++',
  'c#': 'c#',
  kotlin: 'kotlin',
  ruby: 'ruby',
  php: 'php',
  swift: 'swift',
  scala: 'scala',
  dart: 'dart',
  sql: 'sql',
  react: 'reactjs',
  reactjs: 'reactjs',
  node: 'node.js',
  nodejs: 'node.js',
  spring: 'spring-boot',
  kubernetes: 'kubernetes',
  docker: 'docker',
  aws: 'amazon-web-services',
  android: 'android',
  ios: 'ios',
  flutter: 'flutter',
};

const ROLE_STOP_WORDS = new Set([
  'developer',
  'developers',
  'engineer',
  'engineers',
  'programmer',
  'programmers',
  'coder',
  'coders',
  'senior',
  'junior',
  'staff',
  'lead',
  'principal',
  'with',
  'experience',
  'expert',
  'specialist',
  'in',
]);

export interface ParsedFreeQuery {
  raw: string;
  location?: string;
  language?: string;
  stackOverflowTag?: string;
  githubQuery: string;
}

/** Extract location, programming language, and Stack Overflow tag from a natural-language query. */
export function parseFreeQuery(rawQuery: string): ParsedFreeQuery {
  const raw = rawQuery.trim();
  let remaining = raw;
  let location: string | undefined;

  const locMatch = raw.match(/\bin\s+([A-Za-z][A-Za-z\s.-]{1,40})$/i);
  if (locMatch) {
    location = locMatch[1].trim();
    remaining = raw.slice(0, locMatch.index).trim();
  }

  const tokens = remaining
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^[,.;:]+|[,.;:]+$/g, ''))
    .filter(Boolean);

  let language: string | undefined;
  let stackOverflowTag: string | undefined;
  const keywords: string[] = [];

  for (const token of tokens) {
    if (!language && KNOWN_LANGUAGES.has(token)) {
      language = token === 'golang' ? 'go' : token;
    }
    if (!stackOverflowTag && STACK_OVERFLOW_TAG_MAP[token]) {
      stackOverflowTag = STACK_OVERFLOW_TAG_MAP[token];
    }
    if (!ROLE_STOP_WORDS.has(token)) {
      keywords.push(token);
    }
  }

  const ghParts: string[] = [];
  if (keywords.length > 0) {
    ghParts.push(keywords.join(' '));
  } else if (remaining) {
    ghParts.push(remaining);
  }
  if (language) {
    ghParts.push(`language:${language}`);
  }
  if (location) {
    ghParts.push(location.includes(' ') ? `location:"${location}"` : `location:${location}`);
  }
  ghParts.push('type:user');

  return {
    raw,
    location,
    language,
    stackOverflowTag,
    githubQuery: ghParts.join(' '),
  };
}

interface GitHubSearchResponse {
  items?: Array<{
    login?: string;
    html_url?: string;
    avatar_url?: string;
  }>;
}

interface GitHubUserDetail {
  login: string;
  name?: string | null;
  bio?: string | null;
  company?: string | null;
  location?: string | null;
  avatar_url?: string | null;
  html_url: string;
  followers?: number;
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'pepolehub-free-search',
  };
  const token = readEnv('GITHUB_TOKEN');
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function mapGitHubUserToPerson(user: GitHubUserDetail, language?: string): Person {
  const bio = user.bio?.trim() || undefined;
  const companyName = user.company?.trim().replace(/^@/, '') || undefined;
  return {
    id: `gh-${user.login}`,
    name: user.name?.trim() || user.login,
    title: bio ? bio.split(/\r?\n/)[0].slice(0, 100) : 'GitHub Developer',
    about: bio,
    location: user.location?.trim() || undefined,
    avatarUrl: user.avatar_url || undefined,
    profileUrl: user.html_url,
    followers: typeof user.followers === 'number' ? user.followers : undefined,
    company: companyName ? { name: companyName } : undefined,
    pastTitles: [],
    pastCompanies: [],
    schools: [],
    educationDetails: [],
    certifications: [],
    languages: language ? [language] : [],
  };
}

function combinedSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function searchGitHubPeople(
  parsed: ParsedFreeQuery,
  limit: number,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<Person[]> {
  const perPage = Math.min(Math.max(1, limit), 10);
  const url = `https://api.github.com/search/users?q=${encodeURIComponent(parsed.githubQuery)}&per_page=${perPage}`;
  const res = await fetchImpl(url, {
    headers: githubHeaders(),
    signal: combinedSignal(signal),
    cache: 'no-store',
  });
  if (!res.ok) return [];

  const data = (await res.json()) as GitHubSearchResponse;
  const items = (data.items ?? []).filter((item): item is { login: string; html_url: string; avatar_url?: string } =>
    Boolean(item.login && item.html_url),
  );
  if (items.length === 0) return [];

  const detailed = await Promise.allSettled(
    items.slice(0, perPage).map(async (item): Promise<Person> => {
      try {
        const detailRes = await fetchImpl(`https://api.github.com/users/${encodeURIComponent(item.login)}`, {
          headers: githubHeaders(),
          signal: combinedSignal(signal),
          cache: 'no-store',
        });
        if (detailRes.ok) {
          const detail = (await detailRes.json()) as GitHubUserDetail;
          if (detail.login && detail.html_url) {
            return mapGitHubUserToPerson(detail, parsed.language);
          }
        }
      } catch {
        // Fall back to basic search item if detail fetch hits rate limit or timeout.
      }
      return mapGitHubUserToPerson(
        { login: item.login, html_url: item.html_url, avatar_url: item.avatar_url },
        parsed.language,
      );
    }),
  );

  return detailed
    .filter((r): r is PromiseFulfilledResult<Person> => r.status === 'fulfilled')
    .map((r) => r.value);
}

interface StackOverflowAnswerersResponse {
  items?: Array<{
    score?: number;
    post_count?: number;
    user?: {
      user_id?: number;
      display_name?: string;
      profile_image?: string;
      link?: string;
    };
  }>;
}

export async function searchStackOverflowPeople(
  parsed: ParsedFreeQuery,
  limit: number,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<Person[]> {
  if (!parsed.stackOverflowTag) return [];
  const tag = parsed.stackOverflowTag;
  const url = `https://api.stackexchange.com/2.3/tags/${encodeURIComponent(tag)}/top-answerers/all_time?site=stackoverflow`;
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'pepolehub-free-search' },
    signal: combinedSignal(signal),
    cache: 'no-store',
  });
  if (!res.ok) return [];

  const data = (await res.json()) as StackOverflowAnswerersResponse;
  const items = data.items ?? [];
  const people: Person[] = [];
  for (const item of items.slice(0, Math.min(limit, 10))) {
    const user = item.user;
    if (!user?.user_id || !user.display_name || !user.link) continue;
    people.push({
      id: `so-${user.user_id}`,
      name: user.display_name,
      title: `Top ${tag} contributor on Stack Overflow`,
      about:
        typeof item.score === 'number' && typeof item.post_count === 'number'
          ? `Stack Overflow score: ${item.score.toLocaleString()} across ${item.post_count.toLocaleString()} posts.`
          : undefined,
      avatarUrl: user.profile_image || undefined,
      profileUrl: user.link,
      pastTitles: [],
      pastCompanies: [],
      schools: [],
      educationDetails: [],
      certifications: [],
      languages: [tag],
    });
  }
  return people;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function unwrapDdgHref(rawHref: string): string {
  const cleaned = decodeHtmlEntities(rawHref);
  try {
    const url = cleaned.startsWith('//') ? new URL(`https:${cleaned}`) : new URL(cleaned, 'https://duckduckgo.com');
    const uddg = url.searchParams.get('uddg');
    return uddg ? decodeURIComponent(uddg) : url.toString();
  } catch {
    return cleaned;
  }
}

export async function searchDdgLinkedIn(
  rawQuery: string,
  limit: number,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<Person[]> {
  try {
    const body = new URLSearchParams({ q: `site:linkedin.com/in ${rawQuery.trim()}` }).toString();
    const res = await fetchImpl('https://html.duckduckgo.com/html/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://html.duckduckgo.com/',
      },
      body,
      signal: combinedSignal(signal),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const html = await res.text();
    if (!html || /anomaly\.js|challenge/i.test(html)) return [];

    const linkRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRe = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippets = Array.from(html.matchAll(snippetRe)).map((m) => decodeHtmlEntities(m[1]));

    const webResults: WebResult[] = [];
    let index = 0;
    for (const match of html.matchAll(linkRe)) {
      const url = unwrapDdgHref(match[1]);
      const title = decodeHtmlEntities(match[2]);
      const description = snippets[index];
      index++;
      if (url && title) webResults.push({ url, title, description });
    }

    const people: Person[] = [];
    for (const item of webResults) {
      const person = parseLinkedInSerpResult(item);
      if (person) people.push(person);
      if (people.length >= limit) break;
    }
    return people;
  } catch {
    return [];
  }
}

export async function searchPeopleViaFreeSources(
  options: { query: string; mode: SearchMode; limit?: number; signal?: AbortSignal },
  fetchImpl: FetchLike = fetch,
): Promise<SearchResponse> {
  const started = Date.now();
  const maxLimit = options.mode === 'smart' ? SMART_LIMIT : INSTANT_LIMIT;
  const limit = Math.min(Math.max(1, options.limit ?? maxLimit), maxLimit);
  const parsed = parseFreeQuery(options.query);

  const [ddgRes, ghRes, soRes] = await Promise.allSettled([
    searchDdgLinkedIn(options.query, limit, fetchImpl, options.signal),
    searchGitHubPeople(parsed, limit, fetchImpl, options.signal),
    searchStackOverflowPeople(parsed, limit, fetchImpl, options.signal),
  ]);

  const combined: Person[] = [
    ...(ddgRes.status === 'fulfilled' ? ddgRes.value : []),
    ...(ghRes.status === 'fulfilled' ? ghRes.value : []),
    ...(soRes.status === 'fulfilled' ? soRes.value : []),
  ];

  const seen = new Set<string>();
  const people: Person[] = [];
  for (const person of combined) {
    const key = person.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(person);
    if (people.length >= limit) break;
  }

  return {
    people,
    mode: options.mode,
    query: parsed.raw,
    matched: people.length,
    coveragePercent: 100,
    source: 'free-search',
    tookMs: Date.now() - started,
  };
}

export async function getFreePersonById(
  id: string,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<Person | null> {
  if (id.startsWith('gh-')) {
    const login = id.slice(3);
    if (!login) return null;
    try {
      const res = await fetchImpl(`https://api.github.com/users/${encodeURIComponent(login)}`, {
        headers: githubHeaders(),
        signal: combinedSignal(signal),
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const detail = (await res.json()) as GitHubUserDetail;
      return detail.login && detail.html_url ? mapGitHubUserToPerson(detail) : null;
    } catch {
      return null;
    }
  }

  if (id.startsWith('so-')) {
    const userId = id.slice(3);
    if (!userId) return null;
    try {
      const res = await fetchImpl(
        `https://api.stackexchange.com/2.3/users/${encodeURIComponent(userId)}?site=stackoverflow`,
        {
          headers: { Accept: 'application/json', 'User-Agent': 'pepolehub-free-search' },
          signal: combinedSignal(signal),
          cache: 'no-store',
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        items?: Array<{
          user_id?: number;
          display_name?: string;
          profile_image?: string;
          link?: string;
          location?: string;
          reputation?: number;
        }>;
      };
      const user = data.items?.[0];
      if (!user?.user_id || !user.display_name || !user.link) return null;
      return {
        id: `so-${user.user_id}`,
        name: user.display_name,
        title: 'Stack Overflow Contributor',
        about: typeof user.reputation === 'number' ? `Stack Overflow reputation: ${user.reputation.toLocaleString()}.` : undefined,
        location: user.location || undefined,
        avatarUrl: user.profile_image || undefined,
        profileUrl: user.link,
        pastTitles: [],
        pastCompanies: [],
        schools: [],
        educationDetails: [],
        certifications: [],
        languages: [],
      };
    } catch {
      return null;
    }
  }

  return null;
}
