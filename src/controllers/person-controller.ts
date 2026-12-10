import 'server-only';
import { NextResponse } from 'next/server';
import { errorResponse } from '@/lib/http';
import { isValidPersonId } from '@/lib/people/id';
import type { PeopleService } from '@/services/people-service';

/** Controller handling GET /api/people/{id} requests. */
export class PersonController {
  constructor(private readonly peopleService: PeopleService) {}

  async handleGet(rawId: string): Promise<NextResponse> {
    const id = decodeURIComponent(rawId).trim();
    if (!isValidPersonId(id)) {
      return NextResponse.json({ error: 'Invalid profile ID.' }, { status: 400 });
    }

    try {
      const person = await this.peopleService.getById(id);
      if (!person) {
        return NextResponse.json({ error: 'No profile found for this ID.' }, { status: 404 });
      }
      return NextResponse.json({ person });
    } catch (error) {
      return errorResponse(error, 'people');
    }
  }
}
