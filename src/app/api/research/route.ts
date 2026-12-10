import { getServerContainer } from '@/providers/container';

export const runtime = 'nodejs';
// A report takes 30-90 seconds: search, fetch, analyze and write.
export const maxDuration = 300;

/**
 * POST /api/research  { personId } → a server-sent event stream of
 * ResearchEvents ending in a `done` or `error` event.
 */
export async function POST(request: Request) {
  return getServerContainer().researchController.handlePost(request);
}
