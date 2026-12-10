import { getServerContainer } from '@/providers/container';

export const runtime = 'nodejs';

/** POST /api/search  { query, mode?, limit? } → people matching a plain-language query. */
export async function POST(request: Request) {
  return getServerContainer().searchController.handlePost(request);
}
