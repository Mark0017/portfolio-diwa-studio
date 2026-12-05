import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { OwnerGuard } from '../auth/owner.guard';
import { AnalyticsService } from './analytics.service';

@Controller('admin/analytics')
@UseGuards(OwnerGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  overview(@Query('days') days?: string) {
    const parsed = Number.parseInt(days ?? '14', 10);
    return this.analytics.overview(Number.isFinite(parsed) ? Math.min(90, Math.max(7, parsed)) : 14);
  }
}
