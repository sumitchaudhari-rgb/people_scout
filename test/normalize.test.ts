import { describe, expect, it } from 'vitest';
import { displayLocation, headline, normalizePerson, safeUrl, splitList } from '@/lib/people/normalize';
import { isValidPersonId } from '@/lib/people/id';
import { sampleDoc } from './fixtures';

describe('normalizePerson', () => {
  it('maps a full Business Search record', () => {
    const person = normalizePerson(sampleDoc)!;
    expect(person.id).toBe('jane-example-123');
    expect(person.name).toBe('Jane Example');
    expect(person.title).toBe('Staff ML Engineer');
    expect(person.company).toMatchObject({ name: 'ExampleCorp', sizeFrom: 1001, sizeTo: 5000 });
    expect(person.pastTitles).toEqual(['ML Engineer', 'Research Assistant']);
    expect(person.languages).toEqual(['English', 'Hebrew']);
    expect(person.avatarUrl).toBe('https://media.example.com/jane.jpg');
  });

  it('returns null without an identifier', () => {
    expect(normalizePerson({ data: { name: 'No Id' } })).toBeNull();
  });

  it('treats missing fields as unknown, not false', () => {
    const person = normalizePerson({ data: { linkedin_person_id: 'x-1', first_name: 'maría josé' } })!;
    expect(person.name).toBe('María José');
    expect(person.company).toBeUndefined();
    expect(person.followers).toBeUndefined();
    expect(person.pastCompanies).toEqual([]);
  });

  it('rejects non-http URLs for links and images', () => {
    const person = normalizePerson({
      data: { linkedin_person_id: 'x-2', name: 'X', url: 'javascript:alert(1)', avatar: 'data:image/png;base64,AAA' },
    })!;
    expect(person.profileUrl).toBeUndefined();
    expect(person.avatarUrl).toBeUndefined();
  });
});

describe('helpers', () => {
  it('splitList handles strings, arrays and duplicates', () => {
    expect(splitList('a; b ;A; ;c')).toEqual(['a', 'b', 'c']);
    expect(splitList(['x', '', 'y', 3])).toEqual(['x', 'y']);
    expect(splitList(undefined)).toEqual([]);
  });

  it('safeUrl keeps http(s) only', () => {
    expect(safeUrl('https://a.com/x')).toBe('https://a.com/x');
    expect(safeUrl('ftp://a.com')).toBeUndefined();
    expect(safeUrl('not a url')).toBeUndefined();
  });

  it('headline avoids repeating the company', () => {
    const person = normalizePerson(sampleDoc)!;
    expect(headline(person)).toBe('Staff ML Engineer at ExampleCorp');
    expect(headline({ ...person, title: 'Founder, ExampleCorp' })).toBe('Founder, ExampleCorp');
    expect(displayLocation(person)).toBe('Tel Aviv-Yafo');
  });

  it('isValidPersonId accepts slugs and rejects injection attempts', () => {
    expect(isValidPersonId('jane-example-123')).toBe(true);
    expect(isValidPersonId('josé-garcía')).toBe(true);
    expect(isValidPersonId('a')).toBe(false);
    expect(isValidPersonId('x"; drop')).toBe(false);
    expect(isValidPersonId('../etc/passwd')).toBe(false);
  });
});
