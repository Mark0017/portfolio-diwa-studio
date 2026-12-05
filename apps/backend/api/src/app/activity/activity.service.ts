import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Records admin actions for the dashboard's activity feed. Never throws. */
@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(action: string, entityType: string, entityId: string | null, summary: string): Promise<void> {
    try {
      await this.prisma.activityLog.create({
        data: { action, entityType, entityId, summary: summary.slice(0, 300) },
      });
    } catch (error) {
      this.logger.warn(`Could not record activity "${action}": ${(error as Error).message}`);
    }
  }

  recent(limit = 15) {
    return this.prisma.activityLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }
}

@Global()
@Module({ providers: [ActivityService], exports: [ActivityService] })
export class ActivityModule {}
