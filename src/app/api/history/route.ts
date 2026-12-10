import { getServerContainer } from '@/providers/container';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/history → saved searches & research reports (or ?personId=... for one report). */
export function GET(request: Request) {
  return getServerContainer().historyController.handleGet(request);
}

/** DELETE /api/history?kind=searches|reports → clears the specified history list. */
export function DELETE(request: Request) {
  return getServerContainer().historyController.handleDelete(request);
}
