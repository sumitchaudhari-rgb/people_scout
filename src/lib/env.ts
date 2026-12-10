import 'server-only';

/**
 * Read an environment variable and strip whitespace and stray carriage
 * returns, which .env files saved on Windows often carry.
 */
export function readEnv(name: string): string | undefined {
  const value = process.env[name]?.replace(/[\r\n]/g, '').trim();
  return value ? value : undefined;
}

export function getBrightDataApiKey(): string {
  const key = readEnv('BRIGHTDATA_API_KEY');
  if (!key) {
    throw new MissingConfigError(
      'BRIGHTDATA_API_KEY is not set. Copy .env.example to .env.local and add your Bright Data API key.',
    );
  }
  return key;
}

export class MissingConfigError extends Error {
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = 'MissingConfigError';
  }
}
