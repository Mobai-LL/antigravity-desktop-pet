import { describe, expect, it } from 'vitest';
import {
  StatusAggregator,
  classifyTool,
  inferSourceFromTranscriptPath,
  parseTranscriptChunk,
  toolCategoryToAction
} from '../index.js';

describe('tool-classifier', () => {
  it('classifies standard Antigravity tools', () => {
    expect(classifyTool('run_command')).toBe('command');
    expect(classifyTool('write_file')).toBe('write');
    expect(classifyTool('replace_file_content')).toBe('write');
    expect(classifyTool('search_web')).toBe('read');
    expect(classifyTool('browser_open')).toBe('browse');
    expect(classifyTool('invoke_subagent')).toBe('agent');
    expect(classifyTool('ask_question')).toBe('ask');
    expect(classifyTool('custom_mcp_tool')).toBe('other');
  });

  it('maps categories to actions', () => {
    expect(toolCategoryToAction('command')).toBe('terminal');
    expect(toolCategoryToAction('write')).toBe('typing');
    expect(toolCategoryToAction('read')).toBe('read');
  });

  it('infers source from transcript path', () => {
    expect(
      inferSourceFromTranscriptPath('C:\\Users\\u\\.gemini\\antigravity\\brain\\abc\\transcript.jsonl')
    ).toBe('app');
    expect(
      inferSourceFromTranscriptPath('/home/u/.gemini/antigravity-cli/brain/abc/transcript.jsonl')
    ).toBe('cli');
    expect(
      inferSourceFromTranscriptPath('C:\\Users\\u\\.gemini\\antigravity-ide\\brain\\abc\\transcript.jsonl')
    ).toBe('ide');
  });
});

describe('StatusAggregator', () => {
  it('finds the most recently executed task after a cold scan of completed conversations', () => {
    const agg = new StatusAggregator();
    const now = Date.now();
    const earlier = '11111111-1111-4111-8111-111111111111';
    const latest = '22222222-2222-4222-8222-222222222222';
    for (const [conversationId, ts] of [[latest, now - 1000], [earlier, now - 2000]] as const) {
      agg.ingestTranscriptTail({
        conversationId, source: 'app', stepIndex: 4, stepType: 'PLANNER_RESPONSE', status: '', ts
      }, true, now);
    }
    agg.setSessionTitle(latest, 'Newest completed task');

    expect(agg.getSnapshot(now).sessions).toHaveLength(0);
    expect(agg.getConversationToFocus()).toMatchObject({
      conversationId: latest, title: 'Newest completed task'
    });
    expect(agg.getConversationToFocus(earlier)?.conversationId).toBe(earlier);
  });

  it('focuses an executing conversation ahead of a more recently completed task', () => {
    const agg = new StatusAggregator();
    const now = Date.now();
    const running = '11111111-1111-4111-8111-111111111111';
    const completed = '22222222-2222-4222-8222-222222222222';
    agg.ingestHook({ kind: 'PreInvocation', conversationId: running, source: 'app', ts: now - 2000 });
    agg.ingestHook({ kind: 'Stop', conversationId: completed, source: 'app', ts: now - 1000 });

    expect(agg.getConversationToFocus(undefined, now)?.conversationId).toBe(running);
    expect(agg.getConversationToFocus(completed, now)?.conversationId).toBe(completed);

    agg.ingestHook({ kind: 'Stop', conversationId: running, source: 'app', ts: now });
    expect(agg.getConversationToFocus(undefined, now)?.conversationId).toBe(running);
  });

  it('chooses the latest executing conversation across different activity phases', () => {
    const agg = new StatusAggregator();
    const now = Date.now();
    const tooling = '11111111-1111-4111-8111-111111111111';
    const starting = '22222222-2222-4222-8222-222222222222';
    agg.ingestHook({ kind: 'PreToolUse', conversationId: tooling, source: 'app', ts: now - 2000 });
    agg.ingestHook({ kind: 'SessionStart', conversationId: starting, source: 'app', ts: now - 1000 });
    agg.markRead(tooling, now);

    expect(agg.getConversationToFocus(undefined, now)?.conversationId).toBe(starting);

    agg.ingestHook({
      kind: 'Stop', conversationId: tooling, source: 'app', ts: now,
      stop: { reason: 'model_stop', fullyIdle: false }
    });
    expect(agg.getConversationToFocus(undefined, now)?.conversationId).toBe(tooling);
  });

  it('falls back to the latest execution when the remaining active status has expired', () => {
    const agg = new StatusAggregator({ staleMs: 1000 });
    const now = Date.now();
    const expired = '11111111-1111-4111-8111-111111111111';
    const completed = '22222222-2222-4222-8222-222222222222';
    agg.ingestHook({ kind: 'PreInvocation', conversationId: expired, source: 'app', ts: now - 1200 });
    agg.ingestHook({ kind: 'Stop', conversationId: completed, source: 'app', ts: now - 500 });

    expect(agg.getConversationToFocus(undefined, now)?.conversationId).toBe(completed);
  });

  it('keeps the most recent executed root ahead of a read receipt or a child task', () => {
    const agg = new StatusAggregator();
    const now = Date.now();
    const earlier = '11111111-1111-4111-8111-111111111111';
    const latest = '22222222-2222-4222-8222-222222222222';
    const worker = '33333333-3333-4333-8333-333333333333';
    agg.ingestHook({ kind: 'PreInvocation', conversationId: earlier, source: 'app', ts: now - 1000 });
    agg.ingestHook({ kind: 'PostInvocation', conversationId: latest, source: 'app', ts: now - 500 });
    agg.ingestHook({ kind: 'PreInvocation', conversationId: worker, source: 'app', ts: now - 100 });
    agg.syncDbSessions([{
      conversationId: worker, title: 'Child task', source: 'app', status: 'CASCADE_RUN_STATUS_RUNNING',
      parentConversationId: earlier, notFullyIdle: false, lastModifiedAt: now - 100
    }], now);
    agg.markRead(earlier, now);

    expect(agg.getConversationToFocus()?.conversationId).toBe(latest);
  });

  it('transitions through a full session lifecycle', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    let snap = agg.ingestHook({
      kind: 'SessionStart',
      conversationId: 'conv-1',
      source: 'app',
      workspace: 'D:\\AntigravityPet',
      ts: t0
    });
    expect(snap.mood.action).toBe('wave');
    expect(snap.sessions[0].title).toBe('AntigravityPet');

    snap = agg.ingestHook({
      kind: 'PreToolUse',
      conversationId: 'conv-1',
      source: 'app',
      tool: { name: 'run_command', category: 'command', brief: 'npm test' },
      ts: t0 + 1000
    });
    expect(snap.mood.action).toBe('terminal');
    expect(snap.mood.bubbleText).toContain('npm test');

    snap = agg.ingestHook({
      kind: 'PostToolUse',
      conversationId: 'conv-1',
      source: 'app',
      error: 'exit status 1',
      ts: t0 + 2000
    });
    expect(snap.mood.action).toBe('panic');
    expect(snap.mood.phase).toBe('error');

    snap = agg.ingestHook({
      kind: 'Stop',
      conversationId: 'conv-1',
      source: 'app',
      stop: { reason: 'model_stop', fullyIdle: true },
      ts: t0 + 3000
    });
    expect(snap.mood.action).toBe('cheer');
    expect(snap.mood.unreadCount).toBe(1);

    snap = agg.markRead('conv-1', t0 + 4000);
    expect(snap.mood.action).toBe('idle');
    expect(snap.mood.unreadCount).toBe(0);
  });

  it('prioritizes error and unread done over thinking across sessions', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    agg.ingestHook({
      kind: 'PreInvocation',
      conversationId: 'conv-thinking',
      source: 'app',
      ts: t0
    });
    const snap = agg.ingestHook({
      kind: 'Stop',
      conversationId: 'conv-done',
      source: 'app',
      stop: { reason: 'model_stop', fullyIdle: true },
      ts: t0 + 100
    });

    expect(snap.mood.action).toBe('cheer');
    expect(snap.mood.focusConversationId).toBe('conv-done');
    expect(snap.mood.activeCount).toBe(1);
    expect(snap.mood.unreadCount).toBe(1);
  });

  it('syncs sub-second live status from transcript tails without hooks', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    // Historical completed step during initial scan should be ignored
    expect(
      agg.ingestTranscriptTail(
        {
          conversationId: 'old-conv',
          source: 'app',
          stepIndex: 9,
          stepType: 'PLANNER_RESPONSE',
          status: 'DONE',
          ts: t0 - 3600_000
        },
        true,
        t0
      )
    ).toBe(false);

    // Live USER_INPUT -> thinking immediately
    expect(
      agg.ingestTranscriptTail(
        {
          conversationId: 'live-1',
          source: 'app',
          stepIndex: 10,
          stepType: 'USER_INPUT',
          status: 'DONE',
          ts: t0
        },
        false,
        t0
      )
    ).toBe(true);
    expect(agg.getSnapshot(t0).mood.action).toBe('think');

    // Live PLANNER_RESPONSE with write_file -> typing immediately
    agg.ingestTranscriptTail(
      {
        conversationId: 'live-1',
        source: 'app',
        stepIndex: 11,
        stepType: 'PLANNER_RESPONSE',
        status: 'DONE',
        toolName: 'write_file',
        toolBrief: 'App.tsx',
        ts: t0 + 500
      },
      false,
      t0 + 500
    );
    expect(agg.getSnapshot(t0 + 500).mood.action).toBe('typing');

    // Final PLANNER_RESPONSE DONE with no tools -> cheer immediately
    agg.ingestTranscriptTail(
      {
        conversationId: 'live-1',
        source: 'app',
        stepIndex: 12,
        stepType: 'PLANNER_RESPONSE',
        status: 'DONE',
        ts: t0 + 1000
      },
      false,
      t0 + 1000
    );
    const snap = agg.getSnapshot(t0 + 1000);
    expect(snap.mood.action).toBe('cheer');
    expect(snap.mood.unreadCount).toBe(1);
  });

  it('ignores stale DB RUNNING rows and clears cancelled turns when DB reports IDLE', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    // 1. Stale DB RUNNING row (e.g., from yesterday / uncheckpointed main DB) must NOT trigger thinking
    const staleChanged = agg.syncDbSessions(
      [
        {
          conversationId: 'stale-conv',
          title: 'Yesterday Session',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_RUNNING',
          notFullyIdle: true,
          lastModifiedAt: t0 - 12 * 3600_000
        }
      ],
      t0
    );
    expect(staleChanged).toBe(false);
    expect(agg.getSnapshot(t0).mood.activeCount).toBe(0);
    expect(agg.getSnapshot(t0).mood.action).toBe('idle');

    // 2. Cancelled USER_INPUT turn: DB later updates to IDLE -> quietly returns to idle (no fake cheer)
    agg.ingestTranscriptTail(
      {
        conversationId: 'cancelled-conv',
        source: 'app',
        stepIndex: 131,
        stepType: 'USER_INPUT',
        status: 'DONE',
        ts: t0
      },
      false,
      t0
    );
    expect(agg.getSnapshot(t0).mood.activeCount).toBe(1);
    expect(agg.getSnapshot(t0).mood.action).toBe('think');

    // Race protection: older DB IDLE row (before USER_INPUT) must NOT prematurely cancel thinking
    agg.syncDbSessions(
      [
        {
          conversationId: 'cancelled-conv',
          title: 'Cancelled Session',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: t0 - 60_000
        }
      ],
      t0 + 1000
    );
    expect(agg.getSnapshot(t0 + 1000).mood.activeCount).toBe(1);

    // Authoritative DB IDLE row written AFTER USER_INPUT -> clears immediately to idle
    agg.syncDbSessions(
      [
        {
          conversationId: 'cancelled-conv',
          title: 'Cancelled Session',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: t0 + 10_000
        }
      ],
      t0 + 10_500
    );
    const afterCancel = agg.getSnapshot(t0 + 10_500);
    expect(afterCancel.mood.activeCount).toBe(0);
    expect(afterCancel.mood.unreadCount).toBe(0);
    expect(afterCancel.mood.action).toBe('idle');

    // 3. Cold-start initial scan: DB says fresh RUNNING, but transcript already ends with terminal DONE
    agg.syncDbSessions(
      [
        {
          conversationId: 'race-conv',
          title: 'Already Done',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_RUNNING',
          notFullyIdle: true,
          lastModifiedAt: t0 + 20_000
        }
      ],
      t0 + 25_000
    );
    expect(agg.getSnapshot(t0 + 25_000).mood.activeCount).toBe(1);

    agg.ingestTranscriptTail(
      {
        conversationId: 'race-conv',
        source: 'app',
        stepIndex: 5,
        stepType: 'PLANNER_RESPONSE',
        status: 'DONE',
        ts: t0 + 22_000
      },
      true,
      t0 + 25_000
    );
    const afterInitOverride = agg.getSnapshot(t0 + 25_000);
    expect(afterInitOverride.mood.activeCount).toBe(0);
    expect(afterInitOverride.mood.unreadCount).toBe(0);
    expect(afterInitOverride.mood.action).toBe('idle');
  });

  it('keeps remaining active session when acknowledging one completed session out of two', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    // Two concurrent sessions running
    agg.ingestHook({ kind: 'PreInvocation', conversationId: 'c1', source: 'app', ts: t0 });
    agg.ingestHook({ kind: 'PreInvocation', conversationId: 'c2', source: 'app', ts: t0 + 100 });
    expect(agg.getSnapshot(t0 + 100).mood.activeCount).toBe(2);

    // c1 completes while c2 is still running -> activeCount becomes 1, unreadCount becomes 1
    agg.ingestHook({
      kind: 'Stop',
      conversationId: 'c1',
      source: 'app',
      stop: { reason: 'model_stop', fullyIdle: true },
      ts: t0 + 500
    });
    const mid = agg.getSnapshot(t0 + 500);
    expect(mid.mood.activeCount).toBe(1);
    expect(mid.mood.unreadCount).toBe(1);
    expect(mid.mood.focusConversationId).toBe('c1');

    // Clicking ! marks c1 read -> unreadCount drops to 0, c2 stays active (1 进行中 / 思考中)
    const afterC1Read = agg.markRead('c1', t0 + 1000);
    expect(afterC1Read.mood.unreadCount).toBe(0);
    expect(afterC1Read.mood.activeCount).toBe(1);
    expect(afterC1Read.mood.action).toBe('think');
    expect(afterC1Read.mood.focusConversationId).toBe('c2');

    // c2 completes, then user clicks ! -> back to idle
    agg.ingestHook({
      kind: 'Stop',
      conversationId: 'c2',
      source: 'app',
      stop: { reason: 'model_stop', fullyIdle: true },
      ts: t0 + 2000
    });
    const afterC2Read = agg.markRead('c2', t0 + 2500);
    expect(afterC2Read.mood.unreadCount).toBe(0);
    expect(afterC2Read.mood.activeCount).toBe(0);
    expect(afterC2Read.mood.action).toBe('idle');
  });

  it('never flaps active session to done when DB momentarily holds an older IDLE snapshot', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    // Turn starts, model calls run_command, tool finishes -> GENERIC thinking
    agg.ingestTranscriptTail(
      { conversationId: 'flap-1', source: 'app', stepIndex: 1, stepType: 'USER_INPUT', status: 'DONE', ts: t0 },
      false,
      t0
    );
    agg.ingestTranscriptTail(
      {
        conversationId: 'flap-1',
        source: 'app',
        stepIndex: 2,
        stepType: 'PLANNER_RESPONSE',
        status: 'DONE',
        toolName: 'run_command',
        ts: t0 + 2000
      },
      false,
      t0 + 2000
    );
    agg.ingestTranscriptTail(
      { conversationId: 'flap-1', source: 'app', stepIndex: 3, stepType: 'GENERIC', status: 'DONE', ts: t0 + 10_000 },
      false,
      t0 + 10_000
    );

    // Even 20s later, an older DB IDLE snapshot (from t0 - 5s) must NOT flap it to done
    agg.syncDbSessions(
      [
        {
          conversationId: 'flap-1',
          title: 'Active Turn',
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: t0 - 5000
        }
      ],
      t0 + 30_000
    );
    const snap = agg.getSnapshot(t0 + 30_000);
    expect(snap.sessions[0].phase).toBe('thinking');
    expect(snap.mood.activeCount).toBe(1);
    expect(snap.mood.unreadCount).toBe(0);
    expect(snap.mood.action).toBe('think');
  });

  it('handles Antigravity uppercase Stop terminationReason (ERROR and USER_CANCELED)', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    agg.ingestHook({ kind: 'PreInvocation', conversationId: 'u1', source: 'app', ts: t0 });
    const canceled = agg.ingestHook({
      kind: 'Stop',
      conversationId: 'u1',
      source: 'app',
      stop: { reason: 'USER_CANCELED', fullyIdle: true },
      ts: t0 + 1000
    });
    expect(canceled.mood.action).toBe('idle');
    expect(canceled.mood.unreadCount).toBe(0);

    agg.ingestHook({ kind: 'PreInvocation', conversationId: 'u2', source: 'app', ts: t0 + 2000 });
    const errored = agg.ingestHook({
      kind: 'Stop',
      conversationId: 'u2',
      source: 'app',
      stop: { reason: 'ERROR', fullyIdle: true },
      ts: t0 + 3000
    });
    expect(errored.mood.phase).toBe('error');
    expect(errored.mood.action).toBe('panic');
  });

  it('preserves fast read/edit tool name when PLANNER_RESPONSE and GENERIC arrive in same chunk', () => {
    const chunk = Buffer.from(
      JSON.stringify({
        step_index: 10,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-01T06:00:00Z',
        model: 'gemini-4-neon-high',
        tool_calls: [{ name: 'edit_file', args: { Path: 'App.tsx' } }]
      }) +
        '\n' +
        JSON.stringify({
          step_index: 11,
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-01T06:00:00Z',
          content: 'Made 1 replacement'
        }) +
        '\n',
      'utf8'
    );

    const parsed = parseTranscriptChunk(chunk, 'fast-conv', 'app');
    expect(parsed.latestTail?.stepType).toBe('GENERIC');
    expect(parsed.latestTail?.toolName).toBe('edit_file');

    const agg = new StatusAggregator();
    agg.ingestTranscriptTail(parsed.latestTail!, false, Date.parse('2026-12-01T06:00:01Z'));
    const snap = agg.getSnapshot(Date.parse('2026-12-01T06:00:01Z'));
    expect(snap.mood.action).toBe('typing');
  });

  it('skips update_focus/update_steps meta tools in parallel batches so real tools trigger typing/read/terminal', () => {
    const chunk = Buffer.from(
      JSON.stringify({
        step_index: 20,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-01T06:01:00Z',
        model: 'gemini-4-neon-high',
        tool_calls: [
          { name: 'update_focus', args: { focus: 'Editing UI' } },
          { name: 'edit_file', args: { Path: 'CapsuleBar.tsx' } }
        ]
      }) + '\n',
      'utf8'
    );
    const parsed = parseTranscriptChunk(chunk, 'meta-conv', 'app');
    expect(parsed.latestTail?.toolName).toBe('edit_file');
  });

  it('triggers read/typing/terminal from transcript even right after PreInvocation hook, and keeps tool active across PostToolUse until PostInvocation', () => {
    const agg = new StatusAggregator();
    const t0 = 1_700_000_000_000;

    // 1. PreInvocation fires from Hook (sets fromHook=true)
    agg.ingestHook({ kind: 'PreInvocation', conversationId: 'hook-tool', source: 'app', ts: t0 });
    expect(agg.getSnapshot(t0).mood.action).toBe('think');

    // 2. 1s later (< 5s hook window), transcript.jsonl records PLANNER_RESPONSE with read_file -> must switch to 'read' immediately!
    const changed = agg.ingestTranscriptTail(
      {
        conversationId: 'hook-tool',
        source: 'app',
        stepIndex: 5,
        stepType: 'PLANNER_RESPONSE',
        status: 'DONE',
        toolName: 'read_file',
        toolBrief: 'BailongCard.tsx',
        ts: t0 + 1000
      },
      false,
      t0 + 1000
    );
    expect(changed).toBe(true);
    expect(agg.getSnapshot(t0 + 1000).mood.action).toBe('read');

    // 3. PostToolUse fires for edit_file -> shows/keeps 'typing' until PostInvocation clears it
    agg.ingestHook({
      kind: 'PostToolUse',
      conversationId: 'hook-tool',
      source: 'app',
      tool: { name: 'edit_file', category: 'write', brief: 'App.tsx' },
      ts: t0 + 3000
    });
    expect(agg.getSnapshot(t0 + 3000).mood.action).toBe('typing');

    // 4. PostInvocation fires once all tools in batch complete -> returns to 'think'
    agg.ingestHook({
      kind: 'PostInvocation',
      conversationId: 'hook-tool',
      source: 'app',
      ts: t0 + 5000
    });
    expect(agg.getSnapshot(t0 + 5000).mood.action).toBe('think');
  });
});
