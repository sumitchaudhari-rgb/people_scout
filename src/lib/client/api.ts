'use client';

import type { HistoryResponse, SavedReport } from '@/lib/history/types';
import type { Person, SearchMode, SearchResponse } from '@/lib/people/types';

export interface AppStatus {
  search: { configured: boolean; freeSearch?: boolean };
  research: { configured: boolean; model?: string; problem?: string };
}

export async function searchPeopleApi(options: {
  query: string;
  mode: SearchMode;
  limit?: number;
  signal?: AbortSignal;
}): Promise<SearchResponse> {
  const response = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: options.query, mode: options.mode, limit: options.limit }),
    signal: options.signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error ?? `Search failed (HTTP ${response.status}).`);
  }
  return data as SearchResponse;
}

export async function getPersonApi(id: string, signal?: AbortSignal): Promise<Person> {
  const response = await fetch(`/api/people/${encodeURIComponent(decodeURIComponent(id))}`, { signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error ?? `Could not load this profile (HTTP ${response.status}).`);
  }
  return data.person as Person;
}

export async function getStatusApi(signal?: AbortSignal): Promise<AppStatus | null> {
  const response = await fetch('/api/status', { signal });
  return response.ok ? ((await response.json()) as AppStatus) : null;
}

export async function getHistoryApi(signal?: AbortSignal): Promise<HistoryResponse> {
  const response = await fetch('/api/history', { signal });
  if (!response.ok) {
    throw new Error(`Could not load history (HTTP ${response.status}).`);
  }
  return (await response.json()) as HistoryResponse;
}

export async function getSavedReportApi(personId: string, signal?: AbortSignal): Promise<SavedReport | null> {
  const response = await fetch(`/api/history?personId=${encodeURIComponent(personId)}`, { signal });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => ({}))) as { report?: SavedReport | null };
  return data.report ?? null;
}

export async function clearHistoryApi(kind: 'searches' | 'reports'): Promise<void> {
  const response = await fetch(`/api/history?kind=${encodeURIComponent(kind)}`, { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(`Could not clear ${kind} (HTTP ${response.status}).`);
  }
}

export async function startResearchApi(personId: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch('/api/research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personId }),
    signal,
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error ?? `Research request failed (HTTP ${response.status}).`);
  }
  return response;
}
