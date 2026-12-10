import 'server-only';
import type { DefaultWebResearchAdapter } from '@/adapters/web-search-adapter';
import type { LlmService } from '@/services/llm-service';

export interface StatusOverview {
  search: { configured: boolean; freeSearch: boolean };
  research: { configured: boolean; model?: string; problem?: string };
}

/** Service reporting configuration readiness across external APIs and LLM providers. */
export class StatusService {
  constructor(
    private readonly llmService: LlmService,
    private readonly webAdapter: DefaultWebResearchAdapter,
  ) {}

  getStatus(): StatusOverview {
    const llm = this.llmService.getConfig();
    const hasSearchBackend = this.webAdapter.hasPrimaryBackend();
    return {
      search: { configured: true, freeSearch: !hasSearchBackend },
      research: {
        configured: hasSearchBackend && llm.configured,
        model: llm.provider && llm.model ? `${llm.provider}/${llm.model}` : undefined,
        problem: hasSearchBackend ? llm.problem : 'Set BRIGHTDATA_API_KEY or TAVILY_API_KEY in .env.local.',
      },
    };
  }
}
