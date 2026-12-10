import 'server-only';
import type { HistoryResponse, SavedReport, SavedSearch } from '@/lib/history/types';
import type { ReportRepository } from '@/repositories/report-repository';
import type { SearchRepository } from '@/repositories/search-repository';

/** Service managing persisted search history and research reports. */
export class HistoryService {
  constructor(
    private readonly searchRepo: SearchRepository,
    private readonly reportRepo: ReportRepository,
  ) {}

  recordSearch(entry: SavedSearch): void {
    this.searchRepo.saveHistory(entry);
  }

  listSearches(): SavedSearch[] {
    return this.searchRepo.listHistory();
  }

  clearSearches(): void {
    this.searchRepo.clearHistory();
  }

  saveReport(report: SavedReport): void {
    this.reportRepo.save(report);
  }

  getReport(personId: string): SavedReport | null {
    return this.reportRepo.findByPersonId(personId);
  }

  listReports(): SavedReport[] {
    return this.reportRepo.list();
  }

  clearReports(): void {
    this.reportRepo.clear();
  }

  getHistory(): HistoryResponse {
    return {
      searches: this.listSearches(),
      reports: this.listReports(),
    };
  }
}
