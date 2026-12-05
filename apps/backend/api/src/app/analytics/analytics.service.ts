import { Injectable } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ConversationsService } from '../conversations/conversations.service';
import { PrismaService } from '../prisma/prisma.service';

/** Dashboard metrics computed from recorded data only. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly activity: ActivityService,
  ) {}

  async overview(days = 14) {
    const now = Date.now();
    const since7 = new Date(now - 7 * 86_400_000);
    const since14 = new Date(now - 14 * 86_400_000);
    const since30 = new Date(now - 30 * 86_400_000);
    const sinceDaily = new Date(now - days * 86_400_000);

    const [
      agentsByStatus,
      conversationsTotal,
      conversations7,
      conversationsPrev7,
      voiceSessions,
      messagesTotal,
      tokensAll,
      tokens30,
      bySource,
      perAgentRaw,
      dailyRaw,
      recent,
      activity,
      unreadContact,
    ] = await Promise.all([
      this.prisma.agent.groupBy({ by: ['status'], _count: true }),
      this.prisma.conversation.count(),
      this.prisma.conversation.count({ where: { createdAt: { gte: since7 } } }),
      this.prisma.conversation.count({ where: { createdAt: { gte: since14, lt: since7 } } }),
      this.prisma.conversation.count({ where: { channel: 'VOICE' } }),
      this.prisma.conversationMessage.count(),
      this.prisma.usageLog.aggregate({ _sum: { totalTokens: true } }),
      this.prisma.usageLog.aggregate({ _sum: { totalTokens: true }, where: { createdAt: { gte: since30 } } }),
      this.prisma.conversation.groupBy({ by: ['source'], _count: true }),
      this.prisma.conversation.groupBy({
        by: ['agentId'],
        _count: true,
        _sum: { messageCount: true },
        orderBy: { _count: { agentId: 'desc' } },
        take: 8,
      }),
      this.prisma.$queryRaw<Array<{ day: Date; conversations: number; messages: number }>>`
        SELECT d.day::date AS day,
               COALESCE(c.conversations, 0)::int AS conversations,
               COALESCE(m.messages, 0)::int AS messages
        FROM generate_series(date_trunc('day', ${sinceDaily}::timestamptz), date_trunc('day', now()), interval '1 day') AS d(day)
        LEFT JOIN (
          SELECT date_trunc('day', created_at) AS day, count(*) AS conversations
          FROM conversations WHERE created_at >= ${sinceDaily} GROUP BY 1
        ) c ON c.day = d.day
        LEFT JOIN (
          SELECT date_trunc('day', created_at) AS day, count(*) AS messages
          FROM conversation_messages WHERE created_at >= ${sinceDaily} GROUP BY 1
        ) m ON m.day = d.day
        ORDER BY d.day`,
      this.conversations.list({ page: 1, pageSize: 6 }),
      this.activity.recent(12),
      this.prisma.contactMessage.count({ where: { readAt: null } }),
    ]);

    const agentIds = perAgentRaw.map((r) => r.agentId);
    const [agentRows, tokenRows] = await Promise.all([
      this.prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true, status: true } }),
      this.prisma.usageLog.groupBy({ by: ['agentId'], where: { agentId: { in: agentIds } }, _sum: { totalTokens: true } }),
    ]);
    const active = agentsByStatus.find((a) => a.status === 'ACTIVE')?._count ?? 0;
    const inactive = agentsByStatus.find((a) => a.status === 'INACTIVE')?._count ?? 0;

    return {
      agents: { total: active + inactive, active, inactive },
      conversations: { total: conversationsTotal, last7Days: conversations7, previous7Days: conversationsPrev7, voice: voiceSessions },
      messages: { total: messagesTotal },
      tokens: { total: tokensAll._sum.totalTokens ?? 0, last30Days: tokens30._sum.totalTokens ?? 0 },
      bySource: Object.fromEntries(bySource.map((s) => [s.source, s._count])),
      perAgent: perAgentRaw.map((r) => {
        const agent = agentRows.find((a) => a.id === r.agentId);
        return {
          agentId: r.agentId,
          name: agent?.name ?? 'Deleted agent',
          status: agent?.status ?? null,
          conversations: r._count,
          messages: r._sum.messageCount ?? 0,
          tokens: tokenRows.find((t) => t.agentId === r.agentId)?._sum.totalTokens ?? 0,
        };
      }),
      daily: dailyRaw.map((d) => ({
        date: new Date(d.day).toISOString().slice(0, 10),
        conversations: Number(d.conversations),
        messages: Number(d.messages),
      })),
      recentConversations: recent.items,
      recentActivity: activity,
      unreadContactMessages: unreadContact,
    };
  }
}
