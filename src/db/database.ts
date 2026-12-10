import 'server-only';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readEnv } from '@/lib/env';

const globalDb = globalThis as typeof globalThis & {
  __peoplescoutDb?: DatabaseSync;
  __peoplescoutDbPath?: string;
};

function defaultDatabasePath(): string {
  const configured = readEnv('DATABASE_PATH');
  if (configured) return configured;
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
    return ':memory:';
  }
  return resolve(process.cwd(), 'data', 'peoplescout.db');
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS people (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS search_cache (
      cache_key TEXT PRIMARY KEY,
      query TEXT NOT NULL,
      mode TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query_key TEXT NOT NULL UNIQUE,
      query TEXT NOT NULL,
      mode TEXT NOT NULL,
      result_count INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS research_reports (
      person_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      headline TEXT,
      report TEXT NOT NULL,
      sources_json TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
}

/** Open and initialize a SQLite database instance (defaults to `:memory:` in tests). */
export function createDatabase(dbPath = defaultDatabasePath()): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  return db;
}

/** Shared singleton database handle for server repositories. */
export function getDatabase(): DatabaseSync {
  const targetPath = defaultDatabasePath();
  if (!globalDb.__peoplescoutDb || globalDb.__peoplescoutDbPath !== targetPath) {
    if (globalDb.__peoplescoutDb) {
      globalDb.__peoplescoutDb.close();
    }
    globalDb.__peoplescoutDb = createDatabase(targetPath);
    globalDb.__peoplescoutDbPath = targetPath;
  }
  return globalDb.__peoplescoutDb;
}

export function closeDatabase(): void {
  if (globalDb.__peoplescoutDb) {
    globalDb.__peoplescoutDb.close();
    globalDb.__peoplescoutDb = undefined;
    globalDb.__peoplescoutDbPath = undefined;
  }
}
