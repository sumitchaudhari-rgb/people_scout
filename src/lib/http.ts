import 'server-only';
import { NextResponse } from 'next/server';
import { BusinessSearchError } from '@/lib/brightdata/business-search';
import { MissingConfigError } from '@/lib/env';

/** Map known errors to a JSON response the UI can show as-is. */
export function errorResponse(error: unknown, context: string) {
  if (error instanceof MissingConfigError) {
    return NextResponse.json({ error: error.message, setup: true }, { status: error.status });
  }
  if (error instanceof BusinessSearchError) {
    console.error(`[${context}] Business Search ${error.status}`, {
      code: error.code,
      reqId: error.reqId,
      message: error.message,
    });
    // Upstream 4xx are the caller's problem; anything else is a bad gateway.
    // A backend_search_failed for one phrasing is also fixed by the caller.
    const status =
      error.status >= 400 && error.status < 500 ? error.status : error.code === 'backend_search_failed' ? 422 : 502;
    return NextResponse.json(
      { error: error.userMessage, code: error.code, reqId: error.reqId },
      { status },
    );
  }
  console.error(`[${context}]`, error);
  return NextResponse.json({ error: 'Something went wrong. Check the server logs.' }, { status: 500 });
}
