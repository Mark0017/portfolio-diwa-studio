import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AppConfigService } from '../config/app-config.service';
import { GeminiService } from '../gemini/gemini.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiService,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
  ) {}

  /** Reports which integrations are configured and whether the database answers. */
  @Get()
  async health() {
    let database: 'up' | 'down' | 'not-configured' = 'not-configured';
    if (this.config.databaseUrl) {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        database = 'up';
      } catch {
        database = 'down';
      }
    }
    return {
      status: database === 'down' ? 'degraded' : 'ok',
      database,
      gemini: this.gemini.isConfigured ? 'configured' : 'not-configured',
      storage: this.storage.isConfigured ? 'configured' : 'not-configured',
      auth: this.config.supabaseUrl && this.config.ownerUserId ? 'configured' : 'not-configured',
      time: new Date().toISOString(),
    };
  }
}
