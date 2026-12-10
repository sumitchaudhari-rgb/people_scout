import type { ResearchSource } from '@/lib/research/events';

/**
 * Turn [n] citations into Markdown links to the matching kept source.
 * Citations without a kept source stay as plain text, and existing links
 * ([n](url)) or reference definitions ([n]: url) are left alone.
 */
export function linkCitations(markdown: string, sources: ResearchSource[]): string {
  const byRef = new Map(sources.filter((source) => source.ref).map((source) => [source.ref, source.url]));
  return markdown.replace(/\[(\d{1,2})\](?![(:])/g, (match, digits: string) => {
    const url = byRef.get(Number(digits));
    return url ? `[[${digits}]](${url} "cite")` : match;
  });
}
