import 'server-only';
import type { LanguageModel } from 'ai';
import type { LlmConfig } from '@/lib/llm';
import { createConfiguredLanguageModel, resolveLlmConfig } from '@/providers/llm-provider';

export interface LlmProviderAdapter {
  getConfig(): LlmConfig;
  getModel(): { model: LanguageModel; config: LlmConfig };
}

/**
 * Adapter around external LLM provider SDKs configured via `src/providers/llm-provider.ts`.
 */
export class DefaultLlmAdapter implements LlmProviderAdapter {
  getConfig(): LlmConfig {
    return resolveLlmConfig();
  }

  getModel() {
    return createConfiguredLanguageModel();
  }
}
