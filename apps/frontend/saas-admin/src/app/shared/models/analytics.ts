import type { AgentStatus } from './agent';
import type { ConversationListItem, ConversationSource } from './conversation';

export interface ActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  createdAt: string;
}

export interface DailyPoint {
  date: string;
  conversations: number;
  messages: number;
}

export interface AgentUsage {
  agentId: string;
  name: string;
  status: AgentStatus | null;
  conversations: number;
  messages: number;
  tokens: number;
}

/** GET /admin/analytics/overview */
export interface AnalyticsOverview {
  agents: { total: number; active: number; inactive: number };
  conversations: { total: number; last7Days: number; previous7Days: number; voice: number };
  messages: { total: number };
  tokens: { total: number; last30Days: number };
  bySource: Partial<Record<ConversationSource, number>>;
  perAgent: AgentUsage[];
  daily: DailyPoint[];
  recentConversations: ConversationListItem[];
  recentActivity: ActivityItem[];
  unreadContactMessages: number;
}
