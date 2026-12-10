import type { SearchMode } from '@/lib/people/types';
import type { ResearchSource } from '@/lib/research/events';

export interface SavedSearch {
  query: string;
  mode: SearchMode;
  count: number;
  at: number;
}

export interface SavedReport {
  personId: string;
  name: string;
  headline?: string;
  report: string;
  sources: ResearchSource[];
  model: string;
  at: number;
}

export interface HistoryResponse {
  searches: SavedSearch[];
  reports: SavedReport[];
}
