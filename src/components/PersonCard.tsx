import Link from 'next/link';
import { Briefcase, MapPin } from 'lucide-react';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Badge, Card } from '@/components/ui/card';
import { displayLocation, headline } from '@/lib/people/normalize';
import type { Person } from '@/lib/people/types';

export function PersonCard({ person, rank }: { person: Person; rank: number }) {
  const line = headline(person);
  const location = displayLocation(person);

  return (
    <Card className="group relative flex h-full flex-col p-5 transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring">
      <div className="flex items-start gap-4">
        <PersonAvatar name={person.name} src={person.avatarUrl} className="size-14 text-lg" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-semibold leading-snug">
            <Link href={`/people/${encodeURIComponent(person.id)}`} className="after:absolute after:inset-0 focus:outline-none">
              {person.name}
            </Link>
          </h3>
          {line ? <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{line}</p> : null}
        </div>
        <span className="text-xs tabular-nums text-muted-foreground" aria-label={`Rank ${rank}`}>
          #{rank}
        </span>
      </div>

      {person.about ? <p className="mt-4 line-clamp-3 text-sm leading-relaxed">{person.about}</p> : null}

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {location ? (
          <Badge>
            <MapPin className="size-3" aria-hidden />
            {location}
          </Badge>
        ) : null}
        {person.experienceYears !== undefined ? (
          <Badge>
            <Briefcase className="size-3" aria-hidden />
            {person.experienceYears} yrs experience
          </Badge>
        ) : null}
        {person.pastCompanies.slice(0, 2).map((company) => (
          <Badge key={company} title="Past employer">
            ex-{company}
          </Badge>
        ))}
      </div>
    </Card>
  );
}
