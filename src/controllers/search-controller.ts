import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MAX_LIMIT, MAX_QUERY_LENGTH } from '@/lib/brightdata/business-search';
import { errorResponse } from '@/lib/http';
import type { PeopleService } from '@/services/people-service';

const SearchBodySchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Type at least 2 characters.')
    .max(MAX_QUERY_LENGTH, `Keep the query under ${MAX_QUERY_LENGTH} characters.`),
  mode: z.enum(['instant', 'smart']).default('smart'),
  limit: z.number().int().min(1).max(MAX_LIMIT.instant).optional(),
});

/** Controller handling POST /api/search requests. */
export class SearchController {
  constructor(private readonly peopleService: PeopleService) {}

  async handlePost(request: Request): Promise<NextResponse> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Send a JSON body like {"query": "..."}.' }, { status: 400 });
    }

    const parsed = SearchBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
    }

    try {
      const result = await this.peopleService.search({
        ...parsed.data,
        signal: request.signal,
        recordHistory: true,
      });
      return NextResponse.json(result);
    } catch (error) {
      return errorResponse(error, 'search');
    }
  }
}
