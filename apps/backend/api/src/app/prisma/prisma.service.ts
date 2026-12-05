import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';

/**
 * Prisma 7 client using the node-postgres driver adapter.
 * DATABASE_URL should be the Supabase transaction pooler (port 6543). This connection uses a
 * privileged role that bypasses RLS, so every service must enforce authorization itself.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const connectionString = process.env.DATABASE_URL ?? '';
    super({
      adapter: new PrismaPg({
        connectionString,
        max: Number.parseInt(process.env.DATABASE_POOL_MAX ?? '10', 10) || 10,
        connectionTimeoutMillis: 10_000,
        idleTimeoutMillis: 60_000,
      }),
    });
    if (!connectionString) {
      this.logger.warn('DATABASE_URL is not set; database operations will fail.');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
