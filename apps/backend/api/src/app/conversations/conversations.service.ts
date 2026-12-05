import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ConversationChannel,
  DeploymentSource,
  MessageRole,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface StartConversationParams {
  agentId: string;
  source: DeploymentSource;
  channel: ConversationChannel;
  sessionId: string;
  origin?: string;
  userAgent?: string;
  conversationId?: string;
}

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Continues a conversation only when it belongs to the same agent AND visitor session;
   * otherwise starts a new one. Visitors can never append to someone else's conversation.
   */
  async startOrResume(params: StartConversationParams) {
    if (params.conversationId && /^[0-9a-f-]{36}$/i.test(params.conversationId)) {
      const existing = await this.prisma.conversation.findFirst({
        where: { id: params.conversationId, agentId: params.agentId, sessionId: params.sessionId },
      });
      if (existing) return existing;
    }
    return this.prisma.conversation.create({
      data: {
        agentId: params.agentId,
        source: params.source,
        channel: params.channel,
        sessionId: params.sessionId.slice(0, 100),
        origin: params.origin?.slice(0, 255),
        userAgent: params.userAgent?.slice(0, 400),
      },
    });
  }

  async addMessage(conversationId: string, role: MessageRole, content: string, metadata: Record<string, unknown> = {}) {
    const [message] = await this.prisma.$transaction([
      this.prisma.conversationMessage.create({
        data: { conversationId, role, content, metadata: metadata as Prisma.InputJsonValue },
      }),
      this.prisma.conversation.update({
        where: { id: conversationId },
        data: { messageCount: { increment: 1 }, lastMessageAt: new Date() },
      }),
    ]);
    return message;
  }

  /** The most recent `limit` messages in chronological order. */
  async history(conversationId: string, limit: number) {
    if (limit <= 0) return [];
    const rows = await this.prisma.conversationMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { role: true, content: true },
    });
    return rows.reverse();
  }

  // ----------------------------------------------------------------- admin

  async list(query: { agentId?: string; source?: DeploymentSource; channel?: ConversationChannel; page?: number; pageSize?: number }) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.ConversationWhereInput = {};
    if (query.agentId) where.agentId = query.agentId;
    if (query.source) where.source = query.source;
    if (query.channel) where.channel = query.channel;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.conversation.count({ where }),
      this.prisma.conversation.findMany({
        where,
        orderBy: { lastMessageAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          agent: { select: { id: true, name: true, avatarUrl: true } },
          messages: { orderBy: { createdAt: 'asc' }, take: 1, where: { role: 'USER' }, select: { content: true } },
        },
      }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        agent: r.agent,
        source: r.source,
        channel: r.channel,
        origin: r.origin,
        messageCount: r.messageCount,
        preview: r.messages[0]?.content.slice(0, 160) ?? null,
        lastMessageAt: r.lastMessageAt,
        createdAt: r.createdAt,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async get(id: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id },
      include: {
        agent: { select: { id: true, name: true, avatarUrl: true } },
        messages: { orderBy: { createdAt: 'asc' } },
        usageLogs: { select: { totalTokens: true, audioInputSeconds: true, audioOutputSeconds: true } },
      },
    });
    if (!conversation) throw new NotFoundException('Conversation not found.');
    const { usageLogs, ...rest } = conversation;
    return {
      ...rest,
      usage: {
        totalTokens: usageLogs.reduce((s, u) => s + u.totalTokens, 0),
        audioSeconds: usageLogs.reduce((s, u) => s + (u.audioInputSeconds ?? 0) + (u.audioOutputSeconds ?? 0), 0),
      },
    };
  }

  async remove(id: string) {
    const deleted = await this.prisma.conversation.deleteMany({ where: { id } });
    if (!deleted.count) throw new NotFoundException('Conversation not found.');
  }
}
