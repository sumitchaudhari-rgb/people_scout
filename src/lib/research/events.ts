import type { Person } from '@/lib/people/types';

/**
 * Events streamed from POST /api/research as server-sent events.
 * Shared by the server pipeline and the browser client.
 */
export type ResearchStep = 'profile' | 'search' | 'fetch' | 'analyze' | 'write';

export type SourceStatus = 'fetching' | 'analyzing' | 'kept' | 'dropped' | 'failed';

export interface ResearchSource {
  url: string;
  title: string;
  status: SourceStatus;
  /** Citation number in the report, set once the source is kept. */
  ref?: number;
  reason?: string;
  summary?: string;
}

export type ResearchEvent =
  | { type: 'step'; step: ResearchStep; state: 'running' | 'done' | 'skipped'; detail?: string }
  | { type: 'profile'; person: Person }
  | { type: 'source'; source: ResearchSource }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      report: string;
      sources: ResearchSource[];
      model: string;
      durationMs: number;
    }
  | { type: 'error'; message: string };

export function encodeEvent(event: ResearchEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * Incrementally parse an SSE byte stream into ResearchEvents. Returns the
 * events found so far and the unparsed remainder to prepend to the next chunk.
 */
export function parseEvents(buffer: string): { events: ResearchEvent[]; rest: string } {
  const events: ResearchEvent[] = [];
  const blocks = buffer.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data) continue;
    try {
      events.push(JSON.parse(data) as ResearchEvent);
    } catch {
      // Ignore malformed blocks rather than ending the stream.
    }
  }
  return { events, rest };
}
