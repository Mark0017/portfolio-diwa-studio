import { Injectable, NotFoundException } from '@nestjs/common';
import type { DeploymentSource, UsageType } from '../../generated/prisma/client';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
const MANILA = 8 * 3_600_000;
const PAGE_SIZE = 15;
const dateKey = (ms: number) => new Date(ms + MANILA).toISOString().slice(0, 10);

export function reportDates(days: number, now = Date.now()) {
  const today = Math.floor((now + MANILA) / DAY) * DAY - MANILA;
  const local = new Date(today + MANILA);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const since = today - (days - 1) * DAY;
  const previous = Date.UTC(year, month - 1, 1) - MANILA;
  return {
    since: new Date(since),
    earliest: new Date(Math.min(since, previous)),
    dates: Array.from({ length: days }, (_, i) => dateKey(since + i * DAY)),
    month: dateKey(today).slice(0, 7),
    previous: dateKey(previous).slice(0, 7),
    day: local.getUTCDate(),
    monthLength: new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  };
}

const totals = () => ({ requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, failures: 0, voiceMs: 0 });
type Totals = ReturnType<typeof totals>;
type Bucket = Totals & { date: string; type: UsageType; hour: number; chatMs: number; timed: number };
type Conversations = { date: string; source: DeploymentSource; count: number };

function add(target: Totals, values: Totals) {
  for (const field of Object.keys(target) as (keyof Totals)[]) target[field] += values[field];
}

export function summarize(dates: ReturnType<typeof reportDates>, rows: Bucket[], conversations: Conversations[]) {
  const current = totals();
  const previous = totals();
  const selected = totals();
  const daily = new Map(dates.dates.map((day) => [day, totals()]));
  const counts = new Map<string, number>();
  const bySource = new Map<DeploymentSource, number>();
  const byType = new Map<UsageType, Totals>();
  const hours = Array<number>(24).fill(0);
  let chatMs = 0;
  let timed = 0;
  for (const row of rows) {
    if (row.date.startsWith(dates.month)) add(current, row);
    if (row.date.startsWith(dates.previous)) add(previous, row);
    const day = daily.get(row.date);
    if (!day) continue;
    add(day, row);
    add(selected, row);
    const type = byType.get(row.type) ?? totals();
    add(type, row);
    byType.set(row.type, type);
    hours[row.hour] += row.requests;
    chatMs += row.chatMs;
    timed += row.timed;
  }
  for (const { date, source, count } of conversations) {
    if (!daily.has(date)) continue;
    counts.set(date, (counts.get(date) ?? 0) + count);
    bySource.set(source, (bySource.get(source) ?? 0) + count);
  }
  return {
    month: { name: dates.month, day: dates.day, length: dates.monthLength, current, previous },
    selected: { ...selected, conversations: Array.from(counts.values()).reduce((a, b) => a + b, 0), avgChatMs: timed ? chatMs / timed : null },
    daily: Array.from(daily, ([date, data]) => ({ date, ...data, conversations: counts.get(date) ?? 0 })),
    byType: Array.from(byType, ([type, data]) => ({ type, ...data })),
    bySource: Array.from(bySource, ([source, count]) => ({ source, count })),
    hours,
  };
}

@Injectable()
export class AgentReportsService {
  constructor(private readonly prisma: PrismaService, private readonly config: AppConfigService) {}

  private async requireAgent(id: string) {
    if (!await this.prisma.agent.findUnique({ where: { id }, select: { id: true } })) throw new NotFoundException('Agent not found.');
  }

  async usage(agentId: string, days: number, page: number) {
    await this.requireAgent(agentId);
    const dates = reportDates(days);
    const where = { agentId, createdAt: { gte: dates.since } };
    // Timestamps are UTC without time zone. Group in Manila time, never the database host's local zone.
    const [rows, conversations, history, lifetime] = await Promise.all([
      this.prisma.$queryRaw<Bucket[]>`
        SELECT to_char(created_at + interval '8 hours', 'YYYY-MM-DD') AS date,
               extract(hour FROM created_at + interval '8 hours')::int AS hour, type,
               count(*)::int AS requests, (count(*) FILTER (WHERE NOT success))::int AS failures,
               sum(input_tokens)::float8 AS "inputTokens", sum(output_tokens)::float8 AS "outputTokens",
               sum(total_tokens)::float8 AS "totalTokens",
               sum(CASE WHEN type = 'VOICE_SESSION' THEN coalesce(latency_ms, 0) ELSE 0 END)::float8 AS "voiceMs",
               sum(CASE WHEN type = 'TEXT_GENERATION' THEN coalesce(latency_ms, 0) ELSE 0 END)::float8 AS "chatMs",
               (count(latency_ms) FILTER (WHERE type = 'TEXT_GENERATION'))::int AS timed
          FROM usage_logs WHERE agent_id = ${agentId}::uuid AND created_at >= ${dates.earliest}
         GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
      this.prisma.$queryRaw<Conversations[]>`
        SELECT to_char(created_at + interval '8 hours', 'YYYY-MM-DD') AS date, source, count(*)::int AS count
          FROM conversations WHERE agent_id = ${agentId}::uuid AND created_at >= ${dates.since}
         GROUP BY 1, 2 ORDER BY 3 DESC`,
      this.prisma.usageLog.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE,
        select: { id: true, createdAt: true, type: true, source: true, model: true, inputTokens: true, outputTokens: true,
          totalTokens: true, latencyMs: true, success: true, errorCode: true, conversationId: true },
      }),
      this.prisma.usageLog.aggregate({
        where: { agentId }, _count: true, _sum: { totalTokens: true }, _max: { createdAt: true },
      }),
    ]);
    return {
      ...summarize(dates, rows, conversations), page, pageSize: PAGE_SIZE, history,
      lifetime: { requests: lifetime._count, tokens: lifetime._sum.totalTokens ?? 0, lastActivity: lifetime._max.createdAt },
    };
  }

  async security(agentId: string, days: number) {
    await this.requireAgent(agentId);
    const where = {
      agentId, createdAt: { gte: new Date(Date.now() - DAY * days) },
      source: { not: 'PLAYGROUND' as const },
    };
    const [groups, recent] = await Promise.all([
      this.prisma.usageLog.groupBy({ by: ['type', 'success'], where, _count: true }),
      this.prisma.usageLog.findMany({
        where, take: 15, orderBy: { createdAt: 'desc' },
        select: { id: true, type: true, source: true, createdAt: true, success: true, errorCode: true,
          conversation: { select: { origin: true, userAgent: true } } },
      }),
    ]);
    return {
      chat: groups.reduce((n, r) => n + (r.type === 'TEXT_GENERATION' ? r._count : 0), 0),
      voice: groups.reduce((n, r) => n + (r.type === 'VOICE_SESSION' ? r._count : 0), 0),
      failed: groups.reduce((n, r) => n + (r.success ? 0 : r._count), 0),
      recent: recent.map(({ conversation, ...request }) => ({
        ...request, origin: conversation?.origin ?? null, device: deviceLabel(conversation?.userAgent),
      })),
      maxMessages: this.config.publicMaxMessagesPerConversation,
      maxVoiceSeconds: this.config.voiceMaxSessionSeconds,
    };
  }
}

function deviceLabel(ua?: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  const os = ua.match(/Android|Windows|iPhone|iPad|Mac OS|Linux/)?.[0];
  return [browser, os].filter(Boolean).join(' on ') || null;
}
