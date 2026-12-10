import type { WebResult } from '@/lib/brightdata/mcp';
import { isValidPersonId } from '@/lib/people/id';
import type { Person } from '@/lib/people/types';

/** Extract a LinkedIn `/in/<slug>` identifier from a profile URL, if valid. */
export function extractLinkedInId(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return undefined;
    const match = parsed.pathname.match(/^\/in\/([^/?#]+)(?:\/[a-z]{2})?\/?$/i);
    if (!match) return undefined;
    const slug = decodeURIComponent(match[1]).trim();
    return isValidPersonId(slug) ? slug : undefined;
  } catch {
    return undefined;
  }
}

function splitRoleAndCompany(segment: string): { title?: string; companyName?: string } {
  const atMatch = segment.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (atMatch) {
    return { title: atMatch[1].trim() || undefined, companyName: atMatch[2].trim() || undefined };
  }
  return { title: segment.trim() || undefined };
}

/** Turn one Google/DDG SERP result for a LinkedIn `/in/` page into a Person. */
export function parseLinkedInSerpResult(item: WebResult): Person | null {
  const id = extractLinkedInId(item.url);
  if (!id) return null;

  const cleanTitle = item.title.replace(/\s*[|\-–—]\s*LinkedIn.*$/i, '').trim();
  const parts = cleanTitle
    .split(/\s+[-–—]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const rawName = parts[0];
  const name = rawName && rawName.toLowerCase() !== 'linkedin' ? rawName : id;

  let title: string | undefined;
  let companyName: string | undefined;
  if (parts.length >= 2) {
    const parsed = splitRoleAndCompany(parts[1]);
    title = parsed.title;
    companyName = parsed.companyName ?? (parts.length >= 3 ? parts[2] : undefined);
  }

  const description = item.description?.trim() || undefined;
  const locationMatch = description?.match(/(?:^|[·|\n])\s*Location:\s*([^·\n|]{2,60})/i);
  const location = locationMatch?.[1]?.trim() || undefined;

  return {
    id,
    name,
    title,
    about: description,
    location,
    profileUrl: item.url,
    company: companyName ? { name: companyName } : undefined,
    pastTitles: [],
    pastCompanies: [],
    schools: [],
    educationDetails: [],
    certifications: [],
    languages: [],
  };
}
