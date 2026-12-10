import { getServerContainer } from '@/providers/container';

export const runtime = 'nodejs';

/** GET /api/people/{id} → one profile by its identifier. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return getServerContainer().personController.handleGet(id);
}
