import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissingConfigError } from '@/lib/env';
import { DEFAULT_LLM_MODEL, getLanguageModel, getLlmConfig } from '@/lib/llm';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getLlmConfig', () => {
  it('defaults to OpenRouter and requires OPENROUTER_API_KEY', () => {
    vi.stubEnv('LLM_MODEL', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');

    expect(getLlmConfig()).toEqual({
      provider: 'openrouter',
      model: 'openrouter/free',
      keyVar: 'OPENROUTER_API_KEY',
      configured: false,
      problem: 'Set OPENROUTER_API_KEY in .env.local to generate research reports.',
    });
    expect(DEFAULT_LLM_MODEL).toBe('openrouter/openrouter/free');
  });

  it('preserves slashes in OpenRouter model IDs', () => {
    vi.stubEnv('LLM_MODEL', 'openrouter/openai/gpt-4o-mini');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-test');

    expect(getLlmConfig()).toEqual({
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      keyVar: 'OPENROUTER_API_KEY',
      configured: true,
      problem: undefined,
    });
  });

  it('reports malformed LLM_MODEL values and unsupported providers', () => {
    vi.stubEnv('LLM_MODEL', 'no-slash');
    expect(getLlmConfig()).toMatchObject({ configured: false, problem: expect.stringContaining('LLM_MODEL must look like') });

    vi.stubEnv('LLM_MODEL', 'unknown/model');
    expect(getLlmConfig()).toMatchObject({ configured: false, problem: expect.stringContaining('Unsupported LLM provider') });
  });
});

describe('getLanguageModel', () => {
  it('throws MissingConfigError when OPENROUTER_API_KEY is missing', () => {
    vi.stubEnv('LLM_MODEL', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    expect(() => getLanguageModel()).toThrow(MissingConfigError);
  });

  it('creates an OpenRouter chat model using Chat Completions', () => {
    vi.stubEnv('LLM_MODEL', 'openrouter/openrouter/free');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-test');

    const { model, config } = getLanguageModel();
    expect(config).toMatchObject({ provider: 'openrouter', model: 'openrouter/free', configured: true });
    expect(model).toMatchObject({ provider: 'openrouter.chat', modelId: 'openrouter/free' });
  });
});
