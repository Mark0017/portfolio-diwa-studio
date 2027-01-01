import { describe, expect, it } from 'vitest';
import type { UsageReport } from '../../../shared/models';
import { dailyCsv, duration, manilaTime } from './usage-format';

describe('agent activity display', () => {
  it('shows request times in Manila', () => {
    expect(manilaTime('2026-12-31T16:00:00Z')).toContain('Jan 1');
    expect(duration(null)).toBe('—');
    expect(duration(136250)).toBe('2m 16s');
  });

  it('exports unrounded usage for each day, independently of the request history page', () => {
    const daily = [{ date: '2026-12-24', conversations: 5, requests: 17, inputTokens: 12900, outputTokens: 800,
      totalTokens: 13700, failures: 0, voiceMs: 12050 }];
    expect(dailyCsv({ daily } as UsageReport).split('\r\n')[1]).toBe('2026-12-24,5,17,12900,800,13700,12.05,0');
  });
});
