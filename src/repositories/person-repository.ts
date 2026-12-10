import 'server-only';
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '@/db/database';
import type { Person } from '@/lib/people/types';

const MAX_STORED_PEOPLE = 500;

/** Repository managing persisted Person profiles in SQLite. */
export class PersonRepository {
  constructor(private readonly getDb: () => DatabaseSync = getDatabase) {}

  upsertMany(people: Person[]): void {
    if (people.length === 0) return;
    const db = this.getDb();
    const now = Date.now();
    const upsert = db.prepare(
      `INSERT INTO people (id, data, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    );

    db.exec('BEGIN');
    try {
      for (const person of people) {
        upsert.run(person.id.toLowerCase(), JSON.stringify(person), now);
      }
      db.prepare(
        `DELETE FROM people
         WHERE id NOT IN (
           SELECT id FROM people ORDER BY updated_at DESC LIMIT ?
         )`,
      ).run(MAX_STORED_PEOPLE);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  findById(id: string): Person | null {
    const db = this.getDb();
    const row = db
      .prepare('SELECT data FROM people WHERE id = ?')
      .get(id.toLowerCase()) as { data: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.data) as Person;
    } catch {
      return null;
    }
  }

  clear(): void {
    this.getDb().exec('DELETE FROM people');
  }
}
