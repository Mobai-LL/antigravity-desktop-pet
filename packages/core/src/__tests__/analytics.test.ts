import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  calculateCostUsd,
  computeDashboardStats,
  exportProjectsCsv,
  formatCurrency,
  formatTokens,
  parseTranscriptChunk
} from '../index.js';
import type { ConversationMeta } from '../types.js';

describe('transcript-parser', () => {
  it('parses PLANNER_RESPONSE records and ignores incomplete trailing lines', () => {
    const line1 = JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      content: '<USER_REQUEST>\n帮我重构登录模块\n</USER_REQUEST>'
    });
    const line2 = JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-29T08:00:00Z',
      model: 'claude-opus-5-5-medium',
      input_tokens: 10000,
      cache_read_tokens: 40000,
      output_tokens: 1200,
      tool_calls: [{ name: 'write_file' }, { name: 'run_command' }]
    });
    const partial = '{"step_index":2,"type":"PLANNER_RESPO';
    const buf = Buffer.from(`${line1}\n${line2}\n${partial}`, 'utf8');

    const res = parseTranscriptChunk(buf, 'conv-1', 'app');
    expect(res.fallbackTitle).toBe('帮我重构登录模块');
    expect(res.records).toHaveLength(1);
    expect(res.records[0].inputTokens).toBe(10000);
    expect(res.records[0].cacheReadTokens).toBe(40000);
    expect(res.records[0].outputTokens).toBe(1200);
    expect(res.records[0].toolNames).toEqual(['write_file', 'run_command']);
    expect(res.consumedBytes).toBe(Buffer.byteLength(`${line1}\n${line2}\n`, 'utf8'));
  });
});

describe('pricing & analytics', () => {
  it('calculates API-equivalent cost and formats numbers', () => {
    const cost = calculateCostUsd('claude-opus-5-5-medium', 1_000_000, 1_000_000, 100_000);
    // 15 + 1.5 + 7.5 = 24
    expect(cost).toBeCloseTo(24, 5);
    expect(formatTokens(14_540_000)).toBe('14.54M');
    expect(formatCurrency(2, 'CNY', 7.25)).toBe('¥14.5');
  });

  it('aggregates today, models, projects, budget, and CSV export', () => {
    const now = new Date('2026-11-29T14:30:00+08:00').getTime();
    const metas = new Map<string, ConversationMeta>([
      [
        'c1',
        {
          conversationId: 'c1',
          title: '优化桌面猫娘',
          workspace: 'file:///d%3A/AntigravityPet',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: now
        }
      ]
    ]);

    const stats = computeDashboardStats(
      [
        {
          conversationId: 'c1',
          stepIndex: 1,
          createdAt: now - 30_000,
          model: 'gemini-4-neon-medium',
          inputTokens: 20_000,
          cacheReadTokens: 80_000,
          outputTokens: 2_000,
          toolNames: ['write_file'],
          source: 'app'
        }
      ],
      metas,
      DEFAULT_SETTINGS,
      now
    );

    expect(stats.today.totalTokens).toBe(102_000);
    expect(stats.today.cacheHitRate).toBe(80);
    expect(stats.models[0].model).toBe('gemini-4-neon-medium');
    expect(stats.projects[0].displayName).toBe('AntigravityPet');
    expect(stats.realtime.tokensPerSec).toBeGreaterThan(0);

    const csv = exportProjectsCsv(stats.projects, 'CNY', 7.25);
    expect(csv).toContain('AntigravityPet');
  });
});
