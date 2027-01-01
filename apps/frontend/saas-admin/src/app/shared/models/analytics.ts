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

export type UsageType = 'TEXT_GENERATION' | 'VOICE_SESSION' | 'EMBEDDING';

export interface UsageTotals {
  requests: number;
  failures: number;
  voiceMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

interface RequestActivity {
  id: string;
  createdAt: string;
  type: UsageType;
  source: ConversationSource | null;
  success: boolean;
  errorCode: string | null;
}

export interface UsageReport {
  selected: UsageTotals & { conversations: number; avgChatMs: number | null };
  daily: (UsageTotals & { date: string; conversations: number })[];
  byType: (UsageTotals & { type: UsageType })[];
  bySource: { source: ConversationSource; count: number }[];
  hours: number[];
  month: { name: string; day: number; length: number; current: UsageTotals; previous: UsageTotals };
  lifetime: { requests: number; tokens: number; lastActivity: string | null };
  page: number;
  pageSize: number;
  history: (RequestActivity & {
    model: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    latencyMs: number | null;
    conversationId: string | null;
  })[];
}

export interface SecurityReport {
  chat: number;
  voice: number;
  failed: number;
  maxMessages: number;
  maxVoiceSeconds: number;
  recent: (RequestActivity & { origin: string | null; device: string | null })[];
}
