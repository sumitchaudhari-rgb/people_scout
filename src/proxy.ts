import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Optional HTTP Basic auth. Set BASIC_AUTH="user:password" before deploying
 * PeopleHub anywhere public: every search and report is billed to your
 * Bright Data and LLM accounts. Unset, the app is open (fine on localhost).
 */
function credentials(): string | undefined {
  const value = process.env.BASIC_AUTH?.replace(/[\r\n]/g, '').trim();
  return value && value.includes(':') ? value : undefined;
}

function matches(header: string | null, expected: string): boolean {
  if (!header?.startsWith('Basic ')) return false;
  let supplied: string;
  try {
    supplied = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function proxy(request: NextRequest) {
  const expected = credentials();
  if (!expected || matches(request.headers.get('authorization'), expected)) {
    return NextResponse.next();
  }
  return new NextResponse('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="PeopleScout", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|logo.png|logo-mark.png).*)'],
};
