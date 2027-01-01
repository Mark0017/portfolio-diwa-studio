import type { UsageReport, UsageType } from '../../../shared/models';

export const REQUEST_TYPES: Record<UsageType, string> = {
  TEXT_GENERATION: 'Chat', VOICE_SESSION: 'Voice', EMBEDDING: 'Embedding',
};

const manila = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export function manilaTime(iso: string) {
  return manila.format(new Date(iso));
}

export function duration(ms: number | null) {
  if (ms === null) return '—';
  if (ms < 1000) return Math.round(ms) + ' ms';
  if (ms < 60_000) return (ms / 1000).toFixed(1) + 's';
  const seconds = Math.round(ms / 1000);
  return Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
}

export function dailyCsv(report: UsageReport) {
  return [
    'Date (Manila),Conversations,AI requests,Input tokens,Output tokens,Total tokens,Voice seconds,Failed requests',
    ...report.daily.map((d) => [d.date, d.conversations, d.requests, d.inputTokens, d.outputTokens, d.totalTokens,
      d.voiceMs / 1000, d.failures].join(',')),
  ].join('\r\n');
}
