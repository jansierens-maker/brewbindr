import { describe, expect, it, vi } from 'vitest';
vi.mock('../../services/supabaseClient', () => ({ supabase: null }));
import { brusselsToday, dayBefore, endpointTotals, usageDays } from '../../services/aiUsage';

describe('AI usage chart', () => {
  const usage = {
    limit: 10,
    used_today: 2,
    days: [{ day: '2026-11-20', count: 4 }, { day: '2026-12-01', count: 2 }],
    calls: [
      { day: '2026-12-01', endpoint: 'read-lot', ok: 1, failed: 2 },
      { day: '2026-12-01', endpoint: 'generate-recipe', ok: 1, failed: 0 },
      { day: '2026-12-01', endpoint: 'unknown', ok: 3, failed: 0 },
    ],
  };

  it('gives one entry per day, oldest first, with the calls per function', () => {
    const days = usageDays(usage, '2026-12-01', 30);
    expect(days).toHaveLength(30);
    expect(days[0].day).toBe('2026-11-02');
    expect(days[29]).toEqual({ day: '2026-12-01', count: 2, byEndpoint: { 'read-lot': 1, 'generate-recipe': 1 }, failed: 2 });
    expect(days.find(d => d.day === '2026-11-20')).toEqual({ day: '2026-11-20', count: 4, byEndpoint: {}, failed: 0 });
    expect(endpointTotals(days)).toEqual({ 'read-lot': 1, 'generate-recipe': 1 });
  });

  it('counts days across month ends and takes today in Brussels', () => {
    expect(dayBefore('2026-03-01', 1)).toBe('2026-02-28');
    expect(brusselsToday(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02');
  });
});
