import 'server-only';
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '@/db/database';
import type { SavedReport } from '@/lib/history/types';
import type { ResearchSource } from '@/lib/research/events';

const MAX_STORED_REPORTS = 20;

interface ReportRow {
  person_id: string;
  name: string;
  headline: string | null;
  report: string;
  sources_json: string;
  model: string;
  created_at: number;
}

function mapReport(row: ReportRow): SavedReport {
  let sources: ResearchSource[] = [];
  try {
    const parsed = JSON.parse(row.sources_json);
    if (Array.isArray(parsed)) sources = parsed as ResearchSource[];
  } catch {
    sources = [];
  }
  return {
    personId: row.person_id,
    name: row.name,
    headline: row.headline ?? undefined,
    report: row.report,
    sources,
    model: row.model,
    at: row.created_at,
  };
}

/** Repository managing generated research briefs in SQLite. */
export class ReportRepository {
  constructor(private readonly getDb: () => DatabaseSync = getDatabase) {}

  save(report: SavedReport): void {
    const db = this.getDb();
    db.prepare(
      `INSERT INTO research_reports (person_id, name, headline, report, sources_json, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(person_id) DO UPDATE SET
         name = excluded.name,
         headline = excluded.headline,
         report = excluded.report,
         sources_json = excluded.sources_json,
         model = excluded.model,
         created_at = excluded.created_at`,
    ).run(
      report.personId,
      report.name,
      report.headline ?? null,
      report.report,
      JSON.stringify(report.sources),
      report.model,
      report.at,
    );

    db.prepare(
      `DELETE FROM research_reports
       WHERE person_id NOT IN (
         SELECT person_id FROM research_reports ORDER BY created_at DESC LIMIT ?
       )`,
    ).run(MAX_STORED_REPORTS);
  }

  findByPersonId(personId: string): SavedReport | null {
    const row = this.getDb()
      .prepare(
        `SELECT person_id, name, headline, report, sources_json, model, created_at
         FROM research_reports
         WHERE LOWER(person_id) = LOWER(?)`,
      )
      .get(personId) as ReportRow | undefined;
    return row ? mapReport(row) : null;
  }

  list(limit = MAX_STORED_REPORTS): SavedReport[] {
    const rows = this.getDb()
      .prepare(
        `SELECT person_id, name, headline, report, sources_json, model, created_at
         FROM research_reports
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(limit) as unknown as ReportRow[];
    return rows.map(mapReport);
  }

  clear(): void {
    this.getDb().exec('DELETE FROM research_reports');
  }
}
