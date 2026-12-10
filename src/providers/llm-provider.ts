import 'server-only';
import type { LanguageModel } from 'ai';
import { getLanguageModel, getLlmConfig, type LlmConfig } from '@/lib/llm';

/**
 * Provider facade for external LLM APIs (OpenRouter, Anthropic, OpenAI, Google).
 */
export function resolveLlmConfig(): LlmConfig {
  return getLlmConfig();
}

export function createConfiguredLanguageModel(): { model: LanguageModel; config: LlmConfig } {
  return getLanguageModel();
}
