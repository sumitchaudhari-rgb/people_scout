import 'server-only';
import { getBrightDataApiKey } from '@/lib/env';
import { normalizePerson } from '@/lib/people/normalize';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';

/**
 * Bright Data Business Search client for the people category.
 * Docs: https://docs.brightdata.com/products/business-search/introduction
 */
const ENDPOINT = 'https://api.brightdata.com/search/people';

/** Natural-language queries in Instant and Smart are capped at 200 characters. */
export const MAX_QUERY_LENGTH = 200;

/** One billable block per request: 100 results in Instant, 10 in Smart. */
export const MAX_LIMIT: Record<SearchMode, number> = { instant: 100, smart: 10 };

/**
 * Fields the UI reads. Naming them keeps responses small and avoids the
 * default `id_only` view, which returns identifiers only.
 */
export const PERSON_FIELDS = [
  'linkedin_person_id',
  'name',
  'first_name',
  'current_title',
  'about',
  'location',
  'city',
  'country_code',
  'avatar',
  'url',
  'followers',
  'connections',
  'experience_years',
  'current_tenure_months',
  'influencer',
  'past_job_titles',
  'past_company_names',
  'education_schools',
  'education_details',
  'certification_names',
  'languages',
  'current_company_id',
  'current_company_name',
  'current_company_industry',
  'current_company_headquarters',
  'current_company_country_code',
  'current_company_size_from',
  'current_company_size_to',
  'current_company_funding_stage',
  'current_company_description',
] as const;

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 30_000;

export class BusinessSearchError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly reqId?: string,
  ) {
    super(message);
    this.name = 'BusinessSearchError';
  }

  /** Message safe to show in the UI, with a hint for the common setup errors. */
  get userMessage(): string {
    switch (this.status) {
      case 401:
        return 'Bright Data rejected the API key. Check BRIGHTDATA_API_KEY in .env.local.';
      case 403:
        return 'This Bright Data account does not have Business Search access yet. Request access at https://brightdata.com/products/business-search-api.';
      case 429:
        return 'Business Search rate limit reached (60 requests per minute per mode). Try again in a moment.';
      case 500:
        return this.code === 'backend_search_failed'
          ? 'Business Search could not run this query. Rephrase it (for example "CEO of Microsoft" instead of "Chief executive of Microsoft") and try again.'
          : this.message;
      default:
        return this.message;
    }
  }
}

interface RawResponse {
  req_id?: string;
  meta?: { coverage_percent?: number; matched?: number };
  documents?: Array<{ bright_id?: unknown; data?: unknown }>;
  error?: string;
  error_code?: string;
}

type FetchLike = typeof fetch;

interface RequestBody {
  mode: 'ludicrous' | SearchMode;
  query: unknown;
  limit: number;
  offset?: number;
  view: { fields: readonly string[] };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** HTTP statuses the docs mark as retryable with bounded backoff. */
function isRetryable(status: number) {
  return status === 429 || status === 500 || status === 502 || status === 504;
}

function retryDelayMs(response: Response, attempt: number): number {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return Math.min(header, 10) * 1000;
  return 500 * 2 ** attempt;
}

async function post(body: RequestBody, fetchImpl: FetchLike = fetch): Promise<RawResponse> {
  const apiKey = getBrightDataApiKey();
  let lastError: BusinessSearchError | undefined;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch (error) {
      lastError = new BusinessSearchError(
        `Business Search request failed: ${error instanceof Error ? error.message : String(error)}`,
        504,
      );
      await sleep(500 * 2 ** attempt);
      continue;
    }

    const text = await response.text();
    let json: RawResponse = {};
    try {
      json = text ? (JSON.parse(text) as RawResponse) : {};
    } catch {
      json = { error: text.slice(0, 300) };
    }

    if (response.ok) return json;

    lastError = new BusinessSearchError(
      json.error ?? `Business Search returned HTTP ${response.status}`,
      response.status,
      json.error_code,
      json.req_id,
    );

    // In Instant and Smart, offset + limit above 100 fails the same way every
    // time, so a repeated backend_search_failed is not worth another attempt.
    const repeatFailure = json.error_code === 'backend_search_failed' && attempt > 0;
    if (!isRetryable(response.status) || repeatFailure || attempt === MAX_ATTEMPTS - 1) break;
    await sleep(retryDelayMs(response, attempt));
  }

  throw lastError ?? new BusinessSearchError('Business Search request failed', 500);
}

function toPeople(raw: RawResponse): Person[] {
  const seen = new Set<string>();
  const people: Person[] = [];
  for (const doc of raw.documents ?? []) {
    const person = normalizePerson(doc);
    if (person && !seen.has(person.id)) {
      seen.add(person.id);
      people.push(person);
    }
  }
  return people;
}

export interface SearchPeopleOptions {
  query: string;
  mode: SearchMode;
  limit?: number;
  fetchImpl?: FetchLike;
}

/** Natural-language people search in Instant or Smart mode. */
export async function searchPeople({
  query,
  mode,
  limit,
  fetchImpl,
}: SearchPeopleOptions): Promise<SearchResponse> {
  const started = Date.now();
  const cap = MAX_LIMIT[mode];
  const safeLimit = Math.max(1, Math.min(limit ?? cap, cap));
  const raw = await post(
    { mode, query: query.trim(), limit: safeLimit, view: { fields: PERSON_FIELDS } },
    fetchImpl,
  );
  return {
    people: toPeople(raw),
    mode,
    query: query.trim(),
    matched: raw.meta?.matched ?? 0,
    coveragePercent: raw.meta?.coverage_percent ?? 100,
    reqId: raw.req_id,
    tookMs: Date.now() - started,
  };
}

/** Exact profile lookup by `linkedin_person_id`, a Ludicrous `equals` condition. */
export async function getPersonById(id: string, fetchImpl?: FetchLike): Promise<Person | null> {
  const raw = await post(
    {
      mode: 'ludicrous',
      query: { equals: { linkedin_person_id: id } },
      limit: 1,
      view: { fields: PERSON_FIELDS },
    },
    fetchImpl,
  );
  return toPeople(raw)[0] ?? null;
}
