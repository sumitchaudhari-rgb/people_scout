import { getServerContainer } from '@/providers/container';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/status → which features are configured. Reports whether keys are
 * set, never their values.
 */
export function GET() {
  return getServerContainer().statusController.handleGet();
}
