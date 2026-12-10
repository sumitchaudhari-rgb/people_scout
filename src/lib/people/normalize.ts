import type { Person } from './types';

type RawRecord = Record<string, unknown>;

function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

/**
 * Business Search returns list-like text fields as one string joined by "; ".
 * Some fields arrive as arrays. Accept both and drop empties and duplicates.
 */
export function splitList(value: unknown): string[] {
  const parts = Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item : ''))
    : typeof value === 'string'
      ? value.split(';')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = part.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/** Capitalize each word. \b is ASCII-only in JS, so split on separators instead. */
function titleCase(value: string): string {
  return value
    .split(/([\s-]+)/)
    .map((part) => (part ? part.charAt(0).toLocaleUpperCase() + part.slice(1) : part))
    .join('');
}

/** Only http(s) URLs are rendered as links or images. */
export function safeUrl(value: unknown): string | undefined {
  const raw = str(value);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turn one Business Search people document into a Person. Returns null when
 * the record has no usable identifier, because the app links every card to
 * `/people/{id}`.
 */
export function normalizePerson(doc: { bright_id?: unknown; data?: unknown }): Person | null {
  const data = (doc.data && typeof doc.data === 'object' ? doc.data : {}) as RawRecord;
  const id = str(data.linkedin_person_id);
  if (!id) return null;

  const firstName = str(data.first_name);
  const name = str(data.name) ?? (firstName ? titleCase(firstName) : undefined) ?? id;

  const company: Person['company'] = {
    id: str(data.current_company_id),
    name: str(data.current_company_name),
    industry: str(data.current_company_industry),
    headquarters: str(data.current_company_headquarters),
    countryCode: str(data.current_company_country_code),
    sizeFrom: num(data.current_company_size_from),
    sizeTo: num(data.current_company_size_to),
    fundingStage: str(data.current_company_funding_stage),
    description: str(data.current_company_description),
  };
  const hasCompany = Object.values(company).some((value) => value !== undefined);

  return {
    id,
    brightId: str(doc.bright_id),
    name,
    title: str(data.current_title),
    about: str(data.about),
    location: str(data.location),
    city: str(data.city),
    countryCode: str(data.country_code),
    avatarUrl: safeUrl(data.avatar),
    profileUrl: safeUrl(data.url),
    followers: num(data.followers),
    connections: num(data.connections),
    experienceYears: num(data.experience_years),
    currentTenureMonths: num(data.current_tenure_months),
    influencer: typeof data.influencer === 'boolean' ? data.influencer : undefined,
    company: hasCompany ? company : undefined,
    pastTitles: splitList(data.past_job_titles),
    pastCompanies: splitList(data.past_company_names),
    schools: splitList(data.education_schools),
    educationDetails: splitList(data.education_details),
    certifications: splitList(data.certification_names),
    languages: splitList(data.languages),
  };
}

/** A short line for cards: "AI Engineer at Dell Technologies". */
export function headline(person: Person): string | undefined {
  if (person.title && person.company?.name) {
    return person.title.toLowerCase().includes(person.company.name.toLowerCase())
      ? person.title
      : `${person.title} at ${person.company.name}`;
  }
  return person.title ?? person.company?.name;
}

export function displayLocation(person: Person): string | undefined {
  return person.location ?? person.city ?? person.countryCode;
}
