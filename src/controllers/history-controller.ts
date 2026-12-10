import 'server-only';
import { NextResponse } from 'next/server';
import { errorResponse } from '@/lib/http';
import { isValidPersonId } from '@/lib/people/id';
import type { HistoryService } from '@/services/history-service';

/** Controller handling GET and DELETE /api/history requests. */
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  handleGet(request: Request): NextResponse {
    try {
      const { searchParams } = new URL(request.url);
      const personId = searchParams.get('personId')?.trim();
      if (personId) {
        if (!isValidPersonId(personId)) {
          return NextResponse.json({ error: 'Invalid profile ID.' }, { status: 400 });
        }
        return NextResponse.json({ report: this.historyService.getReport(personId) });
      }
      return NextResponse.json(this.historyService.getHistory());
    } catch (error) {
      return errorResponse(error, 'history');
    }
  }

  handleDelete(request: Request): NextResponse {
    try {
      const { searchParams } = new URL(request.url);
      const kind = searchParams.get('kind');
      if (kind !== 'searches' && kind !== 'reports') {
        return NextResponse.json({ error: 'Specify ?kind=searches or ?kind=reports.' }, { status: 400 });
      }
      if (kind === 'searches') {
        this.historyService.clearSearches();
      } else {
        this.historyService.clearReports();
      }
      return NextResponse.json({ ok: true });
    } catch (error) {
      return errorResponse(error, 'history');
    }
  }
}
