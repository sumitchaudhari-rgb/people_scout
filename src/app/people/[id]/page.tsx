'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ProfileView } from '@/components/ProfileView';
import { ResearchPanel } from '@/components/ResearchPanel';
import { Alert, Card } from '@/components/ui/card';
import { getPersonApi } from '@/lib/client/api';
import type { Person } from '@/lib/people/types';

type Settled = { id: string } & ({ kind: 'error'; message: string } | { kind: 'done'; person: Person });

export default function PersonPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getPersonApi(id, controller.signal)
      .then((person) => {
        setSettled({ id, kind: 'done', person });
        document.title = `${person.name} · PeopleScout`;
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setSettled({ id, kind: 'error', message: error.message });
      });
    return () => controller.abort();
  }, [id]);

  const state = settled && settled.id === id ? settled : { kind: 'loading' as const };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? router.back() : router.push('/search'))}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back
      </button>

      {state.kind === 'loading' ? (
        <Card className="h-64 animate-pulse p-6" aria-label="Loading profile">
          <div className="flex gap-5">
            <div className="size-24 rounded-full bg-muted" />
            <div className="flex-1 space-y-3">
              <div className="h-7 w-1/2 rounded bg-muted" />
              <div className="h-4 w-3/4 rounded bg-muted" />
            </div>
          </div>
        </Card>
      ) : null}

      {state.kind === 'error' ? (
        <Alert>
          {state.message}{' '}
          <Link href="/search" className="underline">
            Start a new search
          </Link>
        </Alert>
      ) : null}

      {state.kind === 'done' ? (
        <>
          <ProfileView person={state.person} />
          <ResearchPanel key={state.person.id} person={state.person} />
        </>
      ) : null}
    </main>
  );
}
