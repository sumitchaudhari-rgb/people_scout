import 'server-only';
import { NextResponse } from 'next/server';
import type { StatusService } from '@/services/status-service';

/** Controller handling GET /api/status requests. */
export class StatusController {
  constructor(private readonly statusService: StatusService) {}

  handleGet(): NextResponse {
    return NextResponse.json(this.statusService.getStatus());
  }
}
