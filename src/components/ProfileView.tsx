import { Briefcase, Building2, ExternalLink, GraduationCap, MapPin, Users } from 'lucide-react';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Badge, Card } from '@/components/ui/card';
import { displayLocation, headline } from '@/lib/people/normalize';
import type { Person } from '@/lib/people/types';
import { formatCount } from '@/lib/utils';

function companySize(from?: number, to?: number) {
  if (from && to) return `${from.toLocaleString('en')}–${to.toLocaleString('en')} employees`;
  if (from) return `${from.toLocaleString('en')}+ employees`;
  return undefined;
}

function Section({ title, icon: Icon, items }: { title: string; icon: typeof Briefcase; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
        {title}
      </h3>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item}>
            <Badge className="whitespace-normal py-1 text-left">{item}</Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ProfileView({ person }: { person: Person }) {
  const line = headline(person);
  const location = displayLocation(person);
  const stats = [
    person.experienceYears !== undefined ? `${person.experienceYears} yrs experience` : undefined,
    person.followers !== undefined ? `${formatCount(person.followers)} followers` : undefined,
    person.connections !== undefined ? `${formatCount(person.connections)}${person.connections >= 500 ? '+' : ''} connections` : undefined,
  ].filter(Boolean) as string[];
  const company = person.company;

  return (
    <Card className="p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <PersonAvatar name={person.name} src={person.avatarUrl} className="size-24 text-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight">{person.name}</h1>
          {line ? <p className="mt-1 text-lg text-muted-foreground">{line}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {location ? (
              <Badge>
                <MapPin className="size-3" aria-hidden />
                {location}
              </Badge>
            ) : null}
            {stats.map((stat) => (
              <Badge key={stat}>{stat}</Badge>
            ))}
          </div>
          {person.profileUrl ? (
            <a
              href={person.profileUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              View public profile
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
        </div>
      </div>

      {person.about ? (
        <p className="mt-6 whitespace-pre-line leading-relaxed">{person.about}</p>
      ) : null}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {company?.name ? (
          <section className="md:col-span-2">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Building2 className="size-4 text-muted-foreground" aria-hidden />
              Current company
            </h3>
            <p className="font-medium">{company.name}</p>
            <p className="text-sm text-muted-foreground">
              {[company.industry, company.headquarters, companySize(company.sizeFrom, company.sizeTo), company.fundingStage]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {company.description ? <p className="mt-2 text-sm">{company.description}</p> : null}
          </section>
        ) : null}
        <Section title="Past roles" icon={Briefcase} items={person.pastTitles.slice(0, 12)} />
        <Section title="Past companies" icon={Building2} items={person.pastCompanies.slice(0, 12)} />
        <Section title="Education" icon={GraduationCap} items={[...person.schools, ...person.educationDetails.filter((item) => !person.schools.includes(item))].slice(0, 8)} />
        <Section title="Certifications" icon={GraduationCap} items={person.certifications.slice(0, 10)} />
        <Section title="Languages" icon={Users} items={person.languages} />
      </div>
    </Card>
  );
}
