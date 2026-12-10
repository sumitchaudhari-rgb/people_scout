/**
 * The person record PeopleHub works with, normalized from a Business Search
 * people document. Every field except `id` and `name` is optional: Business
 * Search leaves a field out when the record has no stored value, and a
 * missing value is unknown, not false.
 */
export interface Person {
  /** Profile identifier (`linkedin_person_id`), used for lookups and URLs. */
  id: string;
  /** Business Search envelope ID, unique within the people source. */
  brightId?: string;
  name: string;
  title?: string;
  about?: string;
  location?: string;
  city?: string;
  countryCode?: string;
  avatarUrl?: string;
  profileUrl?: string;
  followers?: number;
  connections?: number;
  experienceYears?: number;
  currentTenureMonths?: number;
  influencer?: boolean;
  company?: PersonCompany;
  pastTitles: string[];
  pastCompanies: string[];
  schools: string[];
  educationDetails: string[];
  certifications: string[];
  languages: string[];
}

export interface PersonCompany {
  id?: string;
  name?: string;
  industry?: string;
  headquarters?: string;
  countryCode?: string;
  sizeFrom?: number;
  sizeTo?: number;
  fundingStage?: string;
  description?: string;
}

export type SearchMode = 'instant' | 'smart';

export interface SearchResponse {
  people: Person[];
  mode: SearchMode;
  query: string;
  /** Records the search reached; see Business Search pagination docs. */
  matched: number;
  /** Share of the index that answered. Below 100 means a partial result set. */
  coveragePercent: number;
  /** Which backend fulfilled the search. */
  source?: 'business-search' | 'web-search' | 'free-search';
  reqId?: string;
  tookMs: number;
}
