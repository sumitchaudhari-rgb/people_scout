import Link from 'next/link';
import { FileSearch, Sparkles, Zap } from 'lucide-react';
import { SearchForm } from '@/components/SearchForm';
import { searchHref } from '@/lib/search-href';
import { SetupNotice } from '@/components/SetupNotice';

const EXAMPLES = [
  'AI engineers in Tel Aviv',
  'Product managers in Berlin with fintech experience',
  'Heads of growth at Series B startups in New York',
  'Data scientists in London with a PhD',
];

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Plain-English search',
    body: 'Describe the people you need. Bright Data Business Search turns the sentence into a structured query over hundreds of millions of professional profiles.',
  },
  {
    icon: Zap,
    title: 'Results in seconds',
    body: 'Instant returns up to 50 matches in a second or two. Smart reranks the candidates and returns the 10 that best fit the request.',
  },
  {
    icon: FileSearch,
    title: 'Cited research briefs',
    body: 'One click searches the public web, drops pages about other people with the same name and writes a brief that cites every claim.',
  },
];

export default function Home() {
  return (
    <main>
      <section className="relative isolate overflow-hidden">
        {/* Decorative aurora, kept from PeopleHub v1. */}
        <div
          aria-hidden
          className="animate-aurora pointer-events-none absolute -inset-10 -z-10 opacity-40 blur-2xl [background-image:repeating-linear-gradient(100deg,#3b82f6_10%,#a5b4fc_15%,#93c5fd_20%,#ddd6fe_25%,#60a5fa_30%)] [background-size:200%_100%] [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_70%)] dark:opacity-25"
        />
        <div className="mx-auto max-w-3xl px-4 pb-16 pt-20 text-center sm:pt-28">
          <h1 className="font-display text-5xl font-semibold tracking-tight sm:text-7xl">
            <i>Find</i> professionals
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-muted-foreground">
            Search people by role, company, skills and location in plain English. Open source, powered by{' '}
            <a
              href="https://brightdata.com/products/business-search-api"
              className="font-medium text-foreground underline underline-offset-4"
              target="_blank"
              rel="noopener noreferrer"
            >
              Bright Data Business Search
            </a>
            .
          </p>

          <div className="mx-auto mt-10 max-w-2xl text-left">
            <SearchForm size="lg" autoFocus />
          </div>

          <div className="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
            {EXAMPLES.map((example) => (
              <Link
                key={example}
                href={searchHref(example, 'smart')}
                className="rounded-full border bg-card/70 px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              >
                {example}
              </Link>
            ))}
          </div>

          <div className="mx-auto mt-8 max-w-2xl">
            <SetupNotice />
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 pb-24 md:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border bg-card/70 p-6">
            <Icon className="size-5 text-primary" aria-hidden />
            <h2 className="mt-3 font-display text-xl font-semibold">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
