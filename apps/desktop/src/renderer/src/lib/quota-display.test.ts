import { describe, expect, it } from 'vitest';
import { describeOrbQuota } from './quota-display';

describe('quota orb display', () => {
  const group = {
    '5h': { remainingFraction: 0.82, resetAt: Date.parse('2026-12-01T16:32:00Z') },
    weekly: { remainingFraction: 0, resetAt: null }
  };

  it('switches independently measured windows and includes the supplied reset', () => {
    const short = describeOrbQuota('Gemini', group, '5h', 'en');
    const weekly = describeOrbQuota('Gemini', group, 'weekly', 'en');
    expect(short.label).toBe('82%');
    expect(short.title).toContain('5-hour · 82% · Resets');
    expect(weekly.label).toBe('0%');
    expect(weekly.title).toContain('Weekly · 0%');
  });

  it('marks missing data and distinguishes a small positive balance from exhaustion', () => {
    expect(describeOrbQuota('Gemini', {}, 'weekly', 'zh-CN').label).toBe('—');
    expect(describeOrbQuota('Gemini', undefined, 'weekly', 'zh-CN').title).toContain('暂无数据');
    expect(describeOrbQuota('Gemini', {
      weekly: { remainingFraction: 0.002, resetAt: null }
    }, 'weekly', 'zh-CN').label).toBe('<1%');
  });
});
