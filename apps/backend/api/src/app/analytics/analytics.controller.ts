import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, Max, Min } from 'class-validator';
import { AgentReportsService } from './agent-reports.service';
import { OwnerGuard } from '../auth/owner.guard';
import { AnalyticsService } from './analytics.service';

class UsageQuery {
  @Type(() => Number) @IsIn([7, 30, 90]) days = 30;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
}

class SecurityQuery {
  @Type(() => Number) @IsIn([1, 7, 30]) days = 7;
}

@Controller('admin')
@UseGuards(OwnerGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService, private readonly reports: AgentReportsService) {}

  @Get('analytics/overview')
  overview(@Query('days') days?: string) {
    const parsed = Number.parseInt(days ?? '14', 10);
    return this.analytics.overview(Number.isFinite(parsed) ? Math.min(90, Math.max(7, parsed)) : 14);
  }

  @Get('agents/:id/usage')
  usage(@Param('id', ParseUUIDPipe) id: string, @Query() query: UsageQuery) {
    return this.reports.usage(id, query.days, query.page);
  }

  @Get('agents/:id/security')
  security(@Param('id', ParseUUIDPipe) id: string, @Query() query: SecurityQuery) {
    return this.reports.security(id, query.days);
  }
}
