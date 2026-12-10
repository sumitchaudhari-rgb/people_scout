import 'server-only';
import type { DefaultWebResearchAdapter, WebSearchSession } from '@/adapters/web-search-adapter';
import { BusinessSearchError } from '@/lib/brightdata/business-search';
import { MissingConfigError } from '@/lib/env';
import { headline } from '@/lib/people/normalize';
import type { Person } from '@/lib/people/types';
import type { ResearchEvent } from '@/lib/research/events';
import { runResearch } from '@/lib/research/pipeline';
import type { HistoryService } from '@/services/history-service';
import type { LlmService } from '@/services/llm-service';
import type { PeopleService } from '@/services/people-service';

/**
 * Service orchestrating cited research briefs across:
 * - Other services (`LlmService`, `PeopleService`, `HistoryService`)
 * - API adapter (`WebResearchAdapter` -> Bright Data MCP / Tavily)
 */
export class ResearchService {
  constructor(
    private readonly peopleService: PeopleService,
    private readonly llmService: LlmService,
    private readonly historyService: HistoryService,
    private readonly webAdapter: DefaultWebResearchAdapter,
  ) {}

  /** Fails fast before opening an SSE stream if no LLM is configured. */
  prepareModel() {
    return this.llmService.getRequiredModel();
  }

  async runForPerson(
    personId: string,
    emit: (event: ResearchEvent) => void,
    signal: AbortSignal,
    preparedLlm = this.llmService.getRequiredModel(),
  ): Promise<void> {
    let webClient: WebSearchSession | undefined;
    let resolvedPerson: Person | null = null;

    const forwardingEmit = (event: ResearchEvent) => {
      if (event.type === 'done' && resolvedPerson) {
        this.historyService.saveReport({
          personId: resolvedPerson.id,
          name: resolvedPerson.name,
          headline: headline(resolvedPerson),
          report: event.report,
          sources: event.sources,
          model: event.model,
          at: Date.now(),
        });
      }
      emit(event);
    };

    try {
      const client = (webClient = await this.webAdapter.connect());
      await runResearch(
        personId,
        {
          lookup: async (id) => {
            const person = await this.peopleService.getById(id, {
              connectWeb: async () => ({ search: (q, s) => client.search(q, s) }),
            });
            resolvedPerson = person;
            return person;
          },
          web: client,
          model: preparedLlm.model,
          modelLabel: `${preparedLlm.config.provider}/${preparedLlm.config.model}`,
        },
        forwardingEmit,
        signal,
      );
    } catch (error) {
      if (!signal.aborted) {
        console.error('[research]', error);
        const message =
          error instanceof BusinessSearchError
            ? error.userMessage
            : error instanceof MissingConfigError
              ? error.message
              : `Research failed: ${error instanceof Error ? error.message : String(error)}`;
        emit({ type: 'error', message });
      }
    } finally {
      await webClient?.close?.();
    }
  }
}
