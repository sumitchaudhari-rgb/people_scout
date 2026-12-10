import 'server-only';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { MissingConfigError, readEnv } from '@/lib/env';

/**
 * Research reports use any provider the Vercel AI SDK supports. Pick one with
 * LLM_MODEL in "provider/model" form and set that provider's API key.
 */
export const DEFAULT_LLM_MODEL = 'openrouter/openrouter/free';

const PROVIDERS = {
  openrouter: {
    keyVar: 'OPENROUTER_API_KEY',
    create: (apiKey: string) => {
      const client = createOpenAI({
        apiKey,
        baseURL: 'https://openrouter.ai/api/v1',
        name: 'openrouter',
      });
      return (model: string) => client.chat(model);
    },
  },
  anthropic: { keyVar: 'ANTHROPIC_API_KEY', create: (apiKey: string) => createAnthropic({ apiKey }) },
  openai: { keyVar: 'OPENAI_API_KEY', create: (apiKey: string) => createOpenAI({ apiKey }) },
  google: {
    keyVar: 'GOOGLE_GENERATIVE_AI_API_KEY',
    create: (apiKey: string) => createGoogleGenerativeAI({ apiKey }),
  },
} as const;

export type ProviderName = keyof typeof PROVIDERS;

export interface LlmConfig {
  provider: string;
  model: string;
  keyVar?: string;
  configured: boolean;
  problem?: string;
}

export function getLlmConfig(): LlmConfig {
  const spec = readEnv('LLM_MODEL') ?? DEFAULT_LLM_MODEL;
  const slash = spec.indexOf('/');
  const provider = slash > 0 ? spec.slice(0, slash) : '';
  const model = slash > 0 ? spec.slice(slash + 1) : '';

  if (!provider || !model) {
    return {
      provider,
      model,
      configured: false,
      problem: `LLM_MODEL must look like "${DEFAULT_LLM_MODEL}", got "${spec}".`,
    };
  }
  if (!(provider in PROVIDERS)) {
    return {
      provider,
      model,
      configured: false,
      problem: `Unsupported LLM provider "${provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}.`,
    };
  }
  const { keyVar } = PROVIDERS[provider as ProviderName];
  const configured = Boolean(readEnv(keyVar));
  return {
    provider,
    model,
    keyVar,
    configured,
    problem: configured ? undefined : `Set ${keyVar} in .env.local to generate research reports.`,
  };
}

export function getLanguageModel(): { model: LanguageModel; config: LlmConfig } {
  const config = getLlmConfig();
  if (!config.configured || !config.keyVar) {
    throw new MissingConfigError(config.problem ?? 'No LLM is configured.');
  }
  const provider = PROVIDERS[config.provider as ProviderName];
  const factory = provider.create(readEnv(config.keyVar)!);
  return { model: factory(config.model), config };
}
