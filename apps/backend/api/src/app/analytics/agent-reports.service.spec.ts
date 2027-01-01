import { describe, expect, it } from 'vitest';
import { reportDates, summarize } from './agent-reports.service';

const bucket = {
  type: 'TEXT_GENERATION' as const, date: '2027-01-01', hour: 4, requests: 2, inputTokens: 20, outputTokens: 3,
  totalTokens: 25, failures: 1, voiceMs: 0, timed: 2, chatMs: 600,
};

describe('agent usage reports', () => {
  it('uses Manila midnight across a year boundary, regardless of the server timezone', () => {
    const range = reportDates(7, Date.parse('2026-12-31T16:00:00Z'));
    expect(range.since.toISOString()).toBe('2026-12-25T16:00:00.000Z');
    expect(range.dates).toHaveLength(7);
    expect(range.dates.at(-1)).toBe('2027-01-01');
    expect(range.previous).toBe('2026-12');
    expect(range.earliest.toISOString()).toBe('2026-11-30T16:00:00.000Z');
    expect(reportDates(90, Date.parse('2028-02-28T16:30:12Z'))).toMatchObject({ day: 29, monthLength: 29 });
  });

  it('keeps month totals separate from the selected range and zero-fills inactive days', () => {
    const range = reportDates(7, Date.parse('2027-01-02T00:00:00Z'));
    const report = summarize(range, [
      bucket, { ...bucket, date: '2026-12-01' },
      { ...bucket, type: 'VOICE_SESSION', requests: 1, hour: 5, voiceMs: 5000, timed: 0, chatMs: 0, failures: 0 },
    ], [{ date: '2027-01-01', source: 'EMBED', count: 2 }, { date: '2027-01-01', source: 'PLAYGROUND', count: 1 }]);
    expect(report.month.previous.totalTokens).toBe(25);
    expect(report.month.current.totalTokens).toBe(50);
    expect(report.selected).toMatchObject({ requests: 3, totalTokens: 50, conversations: 3, failures: 1, avgChatMs: 300 });
    expect(report.byType).toHaveLength(2);
    expect(report.daily.at(-2)).toMatchObject({ totalTokens: 50, voiceMs: 5000, conversations: 3 });
    expect(report.daily.at(-1)).toMatchObject({ totalTokens: 0, conversations: 0 });
    expect(report.hours).toHaveLength(24);
    expect(report.hours[4]).toBe(2);
  });

  it('reports no activity without estimates for an unused agent', () => {
    const report = summarize(reportDates(90), [], []);
    expect(report.daily).toHaveLength(90);
    expect(report.selected).toMatchObject({ requests: 0, avgChatMs: null, totalTokens: 0 });
  });
});
