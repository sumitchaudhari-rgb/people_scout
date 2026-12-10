import 'server-only';
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '@/db/database';
import type { SavedSearch } from '@/lib/history/types';
import type { SearchMode, SearchResponse } from '@/lib/people/types';

const MAX_CACHE_ENTRIES = 50;
const MAX_HISTORY_ENTRIES = 30;

/** Repository managing search result caches and user search history in SQLite. */
export class SearchRepository {
  constructor(private readonly getDb: () => DatabaseSync = getDatabase) {}

  getCachedResponse(cacheKey: string, ttlMs: number): SearchResponse | null {
    const db = this.getDb();
    const row = db
      .prepare('SELECT response_json, created_at FROM search_cache WHERE cache_key = ?')
      .get(cacheKey) as { response_json: string; created_at: number } | undefined;
    if (!row) return null;
    if (Date.now() - row.created_at > ttlMs) {
      db.prepare('DELETE FROM search_cache WHERE cache_key = ?').run(cacheKey);
      return null;
    }
    try {
      return JSON.parse(row.response_json) as SearchResponse;
    } catch {
      return null;
    }
  }

  setCachedResponse(cacheKey: string, query: string, mode: SearchMode, response: SearchResponse): void {
    if (response.people.length === 0) return;
    const db = this.getDb();
    const now = Date.now();
    db.prepare(
      `INSERT INTO search_cache (cache_key, query, mode, response_json, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET
         query = excluded.query,
         mode = excluded.mode,
         response_json = excluded.response_json,
         created_at = excluded.created_at`,
    ).run(cacheKey, query, mode, JSON.stringify(response), now);

    db.prepare(
      `DELETE FROM search_cache
       WHERE cache_key NOT IN (
         SELECT cache_key FROM search_cache ORDER BY created_at DESC LIMIT ?
       )`,
    ).run(MAX_CACHE_ENTRIES);
  }

  saveHistory(entry: SavedSearch): void {
    const db = this.getDb();
    const queryKey = `${entry.mode}:${entry.query.trim().toLowerCase()}`;
    db.prepare(
      `INSERT INTO search_history (query_key, query, mode, result_count, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(query_key) DO UPDATE SET
         query = excluded.query,
         result_count = excluded.result_count,
         created_at = excluded.created_at`,
    ).run(queryKey, entry.query.trim(), entry.mode, entry.count, entry.at);

    db.prepare(
      `DELETE FROM search_history
       WHERE id NOT IN (
         SELECT id FROM search_history ORDER BY created_at DESC LIMIT ?
       )`,
    ).run(MAX_HISTORY_ENTRIES);
  }

  listHistory(limit = MAX_HISTORY_ENTRIES): SavedSearch[] {
    const rows = this.getDb()
      .prepare(
        `SELECT query, mode, result_count, created_at
         FROM search_history
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      query: string;
      mode: SearchMode;
      result_count: number;
      created_at: number;
    }>;

    return rows.map((row) => ({
      query: row.query,
      mode: row.mode,
      count: row.result_count,
      at: row.created_at,
    }));
  }

  clearHistory(): void {
    this.getDb().exec('DELETE FROM search_history');
  }

  clearCache(): void {
    this.getDb().exec('DELETE FROM search_cache');
  }
}
