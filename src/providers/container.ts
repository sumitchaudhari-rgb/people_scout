import 'server-only';
import { BrightDataBusinessSearchAdapter } from '@/adapters/business-search-adapter';
import { DefaultLlmAdapter } from '@/adapters/llm-adapter';
import {
  DefaultFreePeopleAdapter,
  DefaultWebResearchAdapter,
} from '@/adapters/web-search-adapter';
import { HistoryController } from '@/controllers/history-controller';
import { PersonController } from '@/controllers/person-controller';
import { ResearchController } from '@/controllers/research-controller';
import { SearchController } from '@/controllers/search-controller';
import { StatusController } from '@/controllers/status-controller';
import { getDatabase } from '@/db/database';
import { PersonRepository } from '@/repositories/person-repository';
import { ReportRepository } from '@/repositories/report-repository';
import { SearchRepository } from '@/repositories/search-repository';
import { HistoryService } from '@/services/history-service';
import { LlmService } from '@/services/llm-service';
import { PeopleService } from '@/services/people-service';
import { ResearchService } from '@/services/research-service';
import { StatusService } from '@/services/status-service';

export interface ServerContainer {
  personRepository: PersonRepository;
  searchRepository: SearchRepository;
  reportRepository: ReportRepository;
  llmService: LlmService;
  historyService: HistoryService;
  peopleService: PeopleService;
  researchService: ResearchService;
  statusService: StatusService;
  searchController: SearchController;
  personController: PersonController;
  researchController: ResearchController;
  statusController: StatusController;
  historyController: HistoryController;
}

const globalContainer = globalThis as typeof globalThis & {
  __peoplescoutContainer?: ServerContainer;
};

/** Provider registry assembling Database -> Repositories -> Adapters -> Services -> Controllers. */
export function createServerContainer(): ServerContainer {
  // Repositories -> Database
  const personRepository = new PersonRepository(getDatabase);
  const searchRepository = new SearchRepository(getDatabase);
  const reportRepository = new ReportRepository(getDatabase);

  // API Adapters -> External API providers
  const directoryAdapter = new BrightDataBusinessSearchAdapter();
  const webAdapter = new DefaultWebResearchAdapter();
  const freeAdapter = new DefaultFreePeopleAdapter();
  const llmAdapter = new DefaultLlmAdapter();

  // Services (including service-to-service dependencies)
  const llmService = new LlmService(llmAdapter);
  const historyService = new HistoryService(searchRepository, reportRepository);
  const peopleService = new PeopleService(
    personRepository,
    searchRepository,
    directoryAdapter,
    webAdapter,
    freeAdapter,
    llmService,
    historyService,
  );
  const researchService = new ResearchService(peopleService, llmService, historyService, webAdapter);
  const statusService = new StatusService(llmService, webAdapter);

  // Controllers -> Services
  const searchController = new SearchController(peopleService);
  const personController = new PersonController(peopleService);
  const researchController = new ResearchController(researchService);
  const statusController = new StatusController(statusService);
  const historyController = new HistoryController(historyService);

  return {
    personRepository,
    searchRepository,
    reportRepository,
    llmService,
    historyService,
    peopleService,
    researchService,
    statusService,
    searchController,
    personController,
    researchController,
    statusController,
    historyController,
  };
}

export function getServerContainer(): ServerContainer {
  if (!globalContainer.__peoplescoutContainer) {
    globalContainer.__peoplescoutContainer = createServerContainer();
  }
  return globalContainer.__peoplescoutContainer;
}
