'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { linkCitations } from '@/lib/citations';
import type { ResearchSource } from '@/lib/research/events';

export function Markdown({ content, sources = [] }: { content: string; sources?: ResearchSource[] }) {
  return (
    <div className="prose-report">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, title, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={title === 'cite' ? 'citation' : undefined}
              title={title === 'cite' ? href : title}
            >
              {children}
            </a>
          ),
          img: () => null,
        }}
      >
        {linkCitations(content, sources)}
      </ReactMarkdown>
    </div>
  );
}
