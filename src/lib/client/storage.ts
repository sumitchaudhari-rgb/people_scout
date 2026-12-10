'use client';

import type { SavedReport, SavedSearch } from '@/lib/history/types';

export type { SavedReport, SavedSearch };

/**
 * Local browser mirror of history for instant hydration alongside the SQLite backend.
 * Every access is wrapped because storage can be blocked or full.
 */
const SEARCHES_KEY = 'peoplehub:searches:v2';
const REPORTS_KEY = 'peoplehub:reports:v2';
const MAX_SEARCHES = 30;
const MAX_REPORTS = 20;

function read<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, items: T[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
    window.dispatchEvent(new Event('peoplehub:storage'));
  } catch {
    // Storage blocked or full: history is a convenience, so skip it.
  }
}

export function listSearches(): SavedSearch[] {
  return read<SavedSearch>(SEARCHES_KEY);
}

export function saveSearch(search: SavedSearch) {
  const rest = listSearches().filter(
    (item) => !(item.query.toLowerCase() === search.query.toLowerCase() && item.mode === search.mode),
  );
  write(SEARCHES_KEY, [search, ...rest].slice(0, MAX_SEARCHES));
}

export function listReports(): SavedReport[] {
  return read<SavedReport>(REPORTS_KEY);
}

export function getReport(personId: string): SavedReport | undefined {
  return listReports().find((item) => item.personId === personId);
}

export function saveReport(report: SavedReport) {
  const rest = listReports().filter((item) => item.personId !== report.personId);
  write(REPORTS_KEY, [report, ...rest].slice(0, MAX_REPORTS));
}

export function clearHistory(kind: 'searches' | 'reports') {
  write(kind === 'searches' ? SEARCHES_KEY : REPORTS_KEY, []);
}
