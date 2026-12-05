import { Injectable, Logger } from '@nestjs/common';
import type { DeploymentSource, UsageType } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface UsageRecord {
  agentId: string;
  conversationId?: string | null;
  type: UsageType;
  source?: DeploymentSource | null;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  audioInputSeconds?: number | null;
  audioOutputSeconds?: number | null;
  latencyMs?: number | null;
  success?: boolean;
  errorCode?: string | null;
}

/** Records real usage reported by Gemini. Never throws (usage logging must not break chats). */
@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: UsageRecord): Promise<void> {
    try {
      await this.prisma.usageLog.create({
        data: {
          agentId: entry.agentId,
          conversationId: entry.conversationId ?? null,
          type: entry.type,
          source: entry.source ?? null,
          model: entry.model.slice(0, 100),
          inputTokens: entry.inputTokens ?? 0,
          outputTokens: entry.outputTokens ?? 0,
          totalTokens: entry.totalTokens ?? (entry.inputTokens ?? 0) + (entry.outputTokens ?? 0),
          audioInputSeconds: entry.audioInputSeconds ?? null,
          audioOutputSeconds: entry.audioOutputSeconds ?? null,
          latencyMs: entry.latencyMs ?? null,
          success: entry.success ?? true,
          errorCode: entry.errorCode?.slice(0, 100) ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(`Could not record usage: ${(error as Error).message}`);
    }
  }
}
