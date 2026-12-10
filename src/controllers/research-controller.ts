import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { errorResponse } from '@/lib/http';
import { isValidPersonId } from '@/lib/people/id';
import { encodeEvent, type ResearchEvent } from '@/lib/research/events';
import type { ResearchService } from '@/services/research-service';

const ResearchBodySchema = z.object({
  personId: z.string().trim().refine(isValidPersonId, 'Invalid profile ID.'),
});

/** Controller handling POST /api/research SSE streaming requests. */
export class ResearchController {
  constructor(private readonly researchService: ResearchService) {}

  async handlePost(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Send a JSON body like {"personId": "..."}.' }, { status: 400 });
    }

    const parsed = ResearchBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
    }

    let preparedLlm: ReturnType<ResearchService['prepareModel']>;
    try {
      preparedLlm = this.researchService.prepareModel();
    } catch (error) {
      return errorResponse(error, 'research');
    }

    const { personId } = parsed.data;
    const signal = request.signal;
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        let closed = false;
        const emit = (event: ResearchEvent) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(encodeEvent(event)));
          } catch {
            closed = true;
          }
        };

        try {
          await this.researchService.runForPerson(personId, emit, signal, preparedLlm);
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // Already closed by a client disconnect.
            }
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }
}
