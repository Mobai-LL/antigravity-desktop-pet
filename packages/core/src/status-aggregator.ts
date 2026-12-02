import {
  classifyTool,
  toolCategoryLabel,
  toolCategoryToAction
} from './tool-classifier.js';
import type {
  ConversationFocusTarget,
  ConversationMeta,
  HookEvent,
  PetAction,
  PetMood,
  SessionView,
  StatusSnapshot,
  TranscriptLiveTail
} from './types.js';

const DEFAULT_STALE_MS = 10 * 60 * 1000;
const DEFAULT_NON_HOOK_STALE_MS = 3 * 60 * 1000;
const DEFAULT_DB_RUNNING_FRESH_MS = 3 * 60 * 1000;
const DEFAULT_DONE_TTL_MS = 30 * 60 * 1000;
const CONVERSATION_ID_PATTERN = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function isExecuting(phase: SessionView['phase']): boolean {
  return phase === 'thinking' || phase === 'tool' || phase === 'background';
}

interface InternalSession extends SessionView {
  justStarted?: boolean;
  fromHook?: boolean;
  lastTranscriptStep?: number;
  lastTranscriptTs?: number;
  lastTranscriptType?: string;
  hasAssistantStep?: boolean;
  lastDbModifiedAt?: number;
}

export class StatusAggregator {
  private sessions = new Map<string, InternalSession>();
  private titleOverrides = new Map<string, string>();
  private parentMap = new Map<string, string>();
  private taskActivity = new Map<string, { source: ConversationFocusTarget['source']; executedAt: number; workspace?: string }>();
  private staleMs: number;
  private nonHookStaleMs: number;
  private dbRunningFreshMs: number;
  private doneTtlMs: number;

  constructor(options?: {
    staleMs?: number;
    nonHookStaleMs?: number;
    dbRunningFreshMs?: number;
    doneTtlMs?: number;
  }) {
    this.staleMs = options?.staleMs ?? DEFAULT_STALE_MS;
    this.nonHookStaleMs = options?.nonHookStaleMs ?? DEFAULT_NON_HOOK_STALE_MS;
    this.dbRunningFreshMs = options?.dbRunningFreshMs ?? DEFAULT_DB_RUNNING_FRESH_MS;
    this.doneTtlMs = options?.doneTtlMs ?? DEFAULT_DONE_TTL_MS;
  }

  setSessionTitle(conversationId: string, title: string): void {
    const trimmed = title.trim();
    if (!trimmed) return;
    this.titleOverrides.set(conversationId, trimmed);
    const existing = this.sessions.get(conversationId);
    if (existing) {
      existing.title = trimmed;
    }
  }

  getConversationToFocus(conversationId?: string, now = Date.now()): ConversationFocusTarget | undefined {
    if (!conversationId) {
      this.sweepStale(now);
      let latest = 0;
      for (const session of this.sessions.values()) {
        const id = session.conversationId;
        if (!isExecuting(session.phase) || this.parentMap.has(id) ||
            !CONVERSATION_ID_PATTERN.test(id)) continue;
        const executedAt = Math.max(session.startedAt, this.taskActivity.get(id)?.executedAt ?? 0);
        if (executedAt <= latest) continue;
        latest = executedAt;
        conversationId = id;
      }
    }
    if (!conversationId) {
      let latest = 0;
      for (const [id, activity] of this.taskActivity) {
        if (this.parentMap.has(id) || activity.executedAt <= latest) continue;
        latest = activity.executedAt;
        conversationId = id;
      }
    }
    if (!conversationId) return undefined;
    const session = this.sessions.get(conversationId);
    const activity = this.taskActivity.get(conversationId);
    const source = activity?.source ?? session?.source;
    if (!source) return undefined;
    return {
      conversationId,
      source,
      title: this.titleOverrides.get(conversationId) ?? session?.title,
      workspace: activity?.workspace ?? session?.workspace
    };
  }

  private rememberTaskActivity(target: ConversationFocusTarget, executedAt: number): void {
    const { conversationId, source, workspace } = target;
    if (!CONVERSATION_ID_PATTERN.test(conversationId)) return;
    if (!Number.isFinite(executedAt) || executedAt <= 0) return;
    const previous = this.taskActivity.get(conversationId);
    if (previous && previous.executedAt > executedAt) {
      if (workspace && !previous.workspace) previous.workspace = workspace;
      return;
    }
    this.taskActivity.set(conversationId, { source, executedAt, workspace: workspace ?? previous?.workspace });
  }

  /**
   * Sub-second live status sync directly from newly appended transcript.jsonl steps.
   * Works even before the user installs the Hook plugin, avoiding SQLite WAL checkpoint lag!
   */
  ingestTranscriptTail(
    tail: TranscriptLiveTail,
    isInitialScan: boolean,
    now = Date.now()
  ): boolean {
    const id = tail.conversationId;
    if (!id || this.parentMap.has(id)) return false;
    this.rememberTaskActivity(tail, Math.min(now, tail.ts));

    const existing = this.sessions.get(id);
    if (existing?.lastTranscriptStep !== undefined && tail.stepIndex <= existing.lastTranscriptStep) {
      return false;
    }

    const isToolTail =
      (tail.stepType === 'PLANNER_RESPONSE' || tail.stepType === 'GENERIC') &&
      Boolean(tail.toolName);

    // If a live Hook event updated this session within the last 5 seconds, prefer Hook precision
    // for lifecycle transitions — EXCEPT when transcript.jsonl reveals an active tool call
    // (since hooks.json omits PreToolUse to avoid interfering with Antigravity permission prompts).
    if (existing?.fromHook && now - existing.updatedAt < 5000) {
      const hookEndedSession =
        existing.phase === 'done' || existing.phase === 'error' || existing.phase === 'idle';
      if (!isToolTail || (hookEndedSession && tail.ts <= existing.updatedAt)) {
        existing.lastTranscriptStep = tail.stepIndex;
        return false;
      }
    }

    // On cold startup scan, never fire 'done' alerts for historical completed sessions;
    // only pick up actively running sessions (< 90s old).
    // However, if a session was just seeded from a stale DB row and the transcript already
    // shows a terminal completed response, clear it back to idle immediately.
    const ageMs = Math.max(0, now - tail.ts);
    const isActiveStep =
      tail.stepType === 'USER_INPUT' ||
      tail.stepType === 'GENERIC' ||
      (tail.stepType === 'PLANNER_RESPONSE' && Boolean(tail.toolName));

    if (isInitialScan) {
      if (!isActiveStep || ageMs > 90_000) {
        if (existing) {
          existing.lastTranscriptStep = tail.stepIndex;
          existing.lastTranscriptTs = tail.ts || now;
          existing.lastTranscriptType = tail.stepType;
          if (
            !existing.fromHook &&
            (existing.phase === 'thinking' || existing.phase === 'tool' || existing.phase === 'background') &&
            (!isActiveStep || ageMs > 90_000)
          ) {
            existing.phase = 'idle';
            existing.activeTool = undefined;
            existing.unreadDone = false;
            return true;
          }
        }
        return false;
      }
    }

    let session = existing;
    if (!session) {
      session = {
        conversationId: id,
        title: this.resolveTitle(id),
        source: tail.source,
        phase: 'idle',
        model: tail.model,
        unreadDone: false,
        startedAt: tail.ts || now,
        updatedAt: Math.min(now, tail.ts || now),
        fromHook: false,
        lastTranscriptStep: tail.stepIndex,
        lastTranscriptTs: tail.ts || now,
        lastTranscriptType: tail.stepType
      };
      this.sessions.set(id, session);
    }

    session.lastTranscriptStep = tail.stepIndex;
    session.lastTranscriptTs = tail.ts || now;
    session.lastTranscriptType = tail.stepType;
    if (tail.model) session.model = tail.model;
    session.updatedAt = Math.min(now, Math.max(tail.ts || now, now - 1000));
    session.justStarted = false;

    const prevPhase = session.phase;
    const prevTool = session.activeTool?.name;

    if (tail.stepType === 'USER_INPUT') {
      if (session.phase === 'idle' || session.phase === 'done' || session.phase === 'error') {
        session.startedAt = Math.min(now, tail.ts || now);
      }
      session.hasAssistantStep = false;
      session.phase = 'thinking';
      session.activeTool = undefined;
      session.lastError = undefined;
      session.unreadDone = false;
    } else if (tail.stepType === 'GENERIC') {
      if (tail.toolName) {
        session.hasAssistantStep = true;
        session.phase = 'tool';
        session.activeTool = {
          name: tail.toolName,
          category: classifyTool(tail.toolName),
          brief: tail.toolBrief
        };
      } else {
        session.phase = 'thinking';
        session.activeTool = undefined;
      }
      session.lastError = undefined;
    } else if (tail.stepType === 'ERROR_MESSAGE') {
      session.phase = 'error';
      session.activeTool = undefined;
      session.lastError = tail.error || '任务执行出错';
    } else if (tail.stepType === 'PLANNER_RESPONSE') {
      session.hasAssistantStep = true;
      if (tail.status === 'ERROR') {
        session.phase = 'error';
        session.activeTool = undefined;
        session.lastError = tail.error || '模型调用出错';
      } else if (tail.toolName) {
        session.phase = 'tool';
        session.activeTool = {
          name: tail.toolName,
          category: classifyTool(tail.toolName),
          brief: tail.toolBrief
        };
        session.lastError = undefined;
        session.unreadDone = false;
      } else if (tail.status === 'DONE') {
        session.phase = 'done';
        session.activeTool = undefined;
        session.unreadDone = !session.parentConversationId;
      }
    }

    return session.phase !== prevPhase || session.activeTool?.name !== prevTool;
  }

  /**
   * Syncs metadata & fallback running state from Antigravity's conversation_summaries.db.
   * Deduplicates subagent sessions (parentConversationId non-empty) so they never spam completion alerts.
   */
  syncDbSessions(metas: ConversationMeta[], now = Date.now()): boolean {
    let changed = false;

    for (const meta of metas) {
      if (meta.title) {
        this.titleOverrides.set(meta.conversationId, meta.title);
      }
      if (meta.parentConversationId) {
        this.parentMap.set(meta.conversationId, meta.parentConversationId);
      }

      const existing = this.sessions.get(meta.conversationId);
      const dbRawRunning =
        meta.status === 'CASCADE_RUN_STATUS_RUNNING' || meta.notFullyIdle;
      const dbFresh =
        meta.lastModifiedAt > 0 && now - meta.lastModifiedAt <= this.dbRunningFreshMs;
      const isRunning = dbRawRunning && dbFresh;
      if (!meta.parentConversationId && isRunning) {
        this.rememberTaskActivity(meta, Math.min(now, meta.lastModifiedAt));
      }

      if (existing) {
        if (meta.title && existing.title !== meta.title) {
          existing.title = meta.title;
          changed = true;
        }
        if (meta.preview && existing.subtitle !== meta.preview) {
          existing.subtitle = meta.preview;
        }
        if (meta.workspace && !existing.workspace) {
          existing.workspace = meta.workspace;
        }
        if (meta.parentConversationId) {
          existing.parentConversationId = meta.parentConversationId;
        }

        const prevDbMod = existing.lastDbModifiedAt ?? 0;
        const dbModAdvanced = meta.lastModifiedAt > prevDbMod;

        // Only use DB for phase transitions when no recent Hook event (< 15s) owns it
        const hookFresh = existing.fromHook && now - existing.updatedAt < 15_000;
        if (!hookFresh) {
          const isCurrentlyActive =
            existing.phase === 'thinking' ||
            existing.phase === 'tool' ||
            existing.phase === 'background';

          if (isRunning) {
            const newerThanTranscript =
              !existing.lastTranscriptTs || meta.lastModifiedAt > existing.lastTranscriptTs + 1000;

            if (existing.phase === 'idle' && dbModAdvanced && newerThanTranscript) {
              existing.phase = 'thinking';
              existing.startedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.updatedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.hasAssistantStep = false;
              changed = true;
            } else if (isCurrentlyActive && dbModAdvanced) {
              existing.updatedAt = Math.min(
                now,
                Math.max(existing.updatedAt, meta.lastModifiedAt || now)
              );
            }
          } else if (isCurrentlyActive) {
            // DB says IDLE (or stale RUNNING > dbRunningFreshMs).
            // Never let an OLDER DB snapshot override a newer active transcript step
            // (prevents flapping between 进行中 <-> 已完成 during tool execution).
            const latestKnownTs = Math.max(
              existing.startedAt,
              existing.lastTranscriptTs ?? 0
            );
            const dbIdleAfterActivity =
              !dbRawRunning && meta.lastModifiedAt >= latestKnownTs - 1000;
            const staleDbRunning = dbRawRunning && !dbFresh && !existing.lastTranscriptTs;

            if (dbIdleAfterActivity || staleDbRunning) {
              const completedTurn =
                !staleDbRunning &&
                (Boolean(existing.hasAssistantStep) || existing.phase === 'background');
              if (completedTurn) {
                existing.phase = 'done';
                existing.unreadDone = !existing.parentConversationId;
              } else {
                // Cancelled / aborted turn before model replied, or stale DB entry -> quietly idle
                existing.phase = 'idle';
                existing.unreadDone = false;
              }
              existing.activeTool = undefined;
              existing.updatedAt = now;
              changed = true;
            }
          }
        }

        if (meta.lastModifiedAt > 0) {
          existing.lastDbModifiedAt = meta.lastModifiedAt;
        }
      } else if (isRunning && !meta.parentConversationId) {
        const ts = Math.min(now, meta.lastModifiedAt || now);
        this.sessions.set(meta.conversationId, {
          conversationId: meta.conversationId,
          title: meta.title || this.resolveTitle(meta.conversationId, meta.workspace),
          subtitle: meta.preview,
          source: meta.source,
          phase: 'thinking',
          workspace: meta.workspace,
          parentConversationId: meta.parentConversationId,
          unreadDone: false,
          startedAt: ts,
          updatedAt: ts,
          fromHook: false,
          hasAssistantStep: false,
          lastDbModifiedAt: meta.lastModifiedAt
        });
        changed = true;
      }
    }

    return changed;
  }

  ingestHook(event: HookEvent): StatusSnapshot {
    const now = event.ts || Date.now();
    const id = event.conversationId || 'unknown';
    if (event.kind !== 'SessionStart') this.rememberTaskActivity(event, now);
    let session = this.sessions.get(id);

    if (!session) {
      session = {
        conversationId: id,
        title: this.resolveTitle(id, event.workspace),
        source: event.source,
        phase: 'idle',
        model: event.model,
        workspace: event.workspace,
        parentConversationId: this.parentMap.get(id),
        unreadDone: false,
        startedAt: now,
        updatedAt: now,
        fromHook: true
      };
      this.sessions.set(id, session);
    }

    session.fromHook = true;
    if (event.source !== 'unknown') session.source = event.source;
    if (event.model) session.model = event.model;
    if (event.workspace) {
      session.workspace = event.workspace;
      if (!this.titleOverrides.has(id)) {
        session.title = this.resolveTitle(id, event.workspace);
      }
    }
    session.updatedAt = now;
    session.justStarted = false;

    switch (event.kind) {
      case 'SessionStart': {
        session.phase = 'thinking';
        session.activeTool = undefined;
        session.lastError = undefined;
        session.unreadDone = false;
        session.startedAt = now;
        session.justStarted = true;
        break;
      }
      case 'PreInvocation': {
        if (session.phase === 'idle' || session.phase === 'done') {
          session.startedAt = now;
        }
        session.phase = 'thinking';
        session.activeTool = undefined;
        session.lastError = undefined;
        session.unreadDone = false;
        break;
      }
      case 'PostInvocation': {
        // Antigravity fires PostInvocation after all tool calls in the batch complete.
        if (session.phase !== 'error' && session.phase !== 'done') {
          session.phase = 'thinking';
          session.activeTool = undefined;
        }
        break;
      }
      case 'PreToolUse': {
        const toolName = event.tool?.name ?? 'unknown_tool';
        const category = event.tool?.category ?? classifyTool(toolName);
        session.phase = 'tool';
        session.activeTool = {
          name: toolName,
          category,
          brief: event.tool?.brief
        };
        session.lastError = undefined;
        session.unreadDone = false;
        break;
      }
      case 'PostToolUse': {
        if (event.error && event.error.trim().length > 0) {
          session.phase = 'error';
          session.lastError = event.error.trim();
        } else {
          const toolName = event.tool?.name?.trim();
          const isMetaTool =
            toolName &&
            (toolName.toLowerCase() === 'update_focus' ||
              toolName.toLowerCase() === 'update_steps');
          if (toolName && !isMetaTool) {
            // Keep/show tool action on PostToolUse so fast tools (<750ms) still trigger
            // read/typing/terminal and parallel tool batches stay active until PostInvocation/PreInvocation.
            session.phase = 'tool';
            session.activeTool = {
              name: toolName,
              category: event.tool?.category ?? classifyTool(toolName),
              brief: event.tool?.brief
            };
          } else {
            session.phase = 'thinking';
            session.activeTool = undefined;
          }
          session.lastError = undefined;
        }
        break;
      }
      case 'Stop': {
        session.activeTool = undefined;
        const normReason = (event.stop?.reason ?? '').trim().toUpperCase();
        const fullyIdle = event.stop?.fullyIdle ?? true;
        if (event.error || normReason === 'ERROR') {
          session.phase = 'error';
          session.lastError = event.error || '任务异常终止';
        } else if (normReason === 'USER_CANCELED') {
          session.phase = 'idle';
          session.unreadDone = false;
          session.lastError = undefined;
        } else if (!fullyIdle) {
          session.phase = 'background';
        } else {
          session.phase = 'done';
          // Subagent sessions don't trigger unread alert
          session.unreadDone = !session.parentConversationId;
        }
        break;
      }
    }

    return this.getSnapshot(now);
  }

  markRead(conversationId: string, now = Date.now()): StatusSnapshot {
    const session = this.sessions.get(conversationId);
    if (session) {
      session.unreadDone = false;
      if (session.phase === 'done' || session.phase === 'error') {
        session.phase = 'idle';
        session.lastError = undefined;
      }
      session.updatedAt = now;
    }
    return this.getSnapshot(now);
  }

  markAllRead(now = Date.now()): StatusSnapshot {
    for (const session of this.sessions.values()) {
      session.unreadDone = false;
      if (session.phase === 'done' || session.phase === 'error') {
        session.phase = 'idle';
        session.lastError = undefined;
      }
    }
    return this.getSnapshot(now);
  }

  sweepStale(now = Date.now()): boolean {
    let changed = false;
    for (const session of this.sessions.values()) {
      const age = now - session.updatedAt;
      const activeLimit = session.fromHook ? this.staleMs : this.nonHookStaleMs;
      if (
        (session.phase === 'thinking' || session.phase === 'tool') &&
        age > activeLimit
      ) {
        session.phase = 'idle';
        session.activeTool = undefined;
        changed = true;
      } else if (
        (session.phase === 'done' || session.phase === 'error') &&
        age > this.doneTtlMs
      ) {
        session.phase = 'idle';
        session.unreadDone = false;
        session.lastError = undefined;
        changed = true;
      }
    }
    return changed;
  }

  getSnapshot(now = Date.now()): StatusSnapshot {
    this.sweepStale(now);

    const list = Array.from(this.sessions.values())
      .filter((s) => !s.parentConversationId)
      .map(
        ({
          justStarted: _j,
          fromHook: _f,
          lastTranscriptStep: _lt,
          lastTranscriptTs: _lts,
          lastTranscriptType: _ltt,
          hasAssistantStep: _ha,
          lastDbModifiedAt: _ld,
          ...view
        }) => view
      )
      .sort((a, b) => {
        const prioDiff = this.sessionPriority(b) - this.sessionPriority(a);
        if (prioDiff !== 0) return prioDiff;
        return b.updatedAt - a.updatedAt;
      });

    const mood = this.computeMood(list, now);
    return { sessions: list, mood };
  }

  private resolveTitle(conversationId: string, workspace?: string): string {
    const override = this.titleOverrides.get(conversationId);
    if (override) return override;
    if (workspace) {
      const parts = workspace.replace(/\\/g, '/').split('/').filter(Boolean);
      const tail = parts[parts.length - 1];
      if (tail) return tail;
    }
    return `会话 ${conversationId.slice(0, 6)}`;
  }

  private sessionPriority(session: SessionView): number {
    if (session.phase === 'error') return 100;
    if (session.phase === 'done' && session.unreadDone) return 90;
    if (session.phase === 'tool' && session.activeTool?.category === 'ask') return 85;
    if (session.phase === 'tool') return 70;
    if (session.phase === 'thinking') return 60;
    if (session.phase === 'background') return 40;
    return 10;
  }

  private computeMood(sortedSessions: SessionView[], now: number): PetMood {
    const unreadCount = sortedSessions.filter((s) => s.unreadDone).length;
    const activeCount = sortedSessions.filter((s) => isExecuting(s.phase)).length;

    const top = sortedSessions[0];
    if (!top || top.phase === 'idle') {
      return {
        action: 'idle',
        phase: 'idle',
        bubbleText: '摸鱼待机中，随时听候差遣喵~',
        unreadCount,
        activeCount,
        updatedAt: now
      };
    }

    const internal = this.sessions.get(top.conversationId);
    let action: PetAction = 'idle';
    let bubbleText = '';

    switch (top.phase) {
      case 'error':
        action = 'panic';
        bubbleText = top.lastError
          ? `出错了喵：${top.lastError.slice(0, 42)}`
          : `「${top.title}」遇到错误了喵！`;
        break;
      case 'done':
        action = 'cheer';
        bubbleText = `「${top.title}」完成啦，快来看看喵！`;
        break;
      case 'tool': {
        const cat = top.activeTool?.category ?? 'other';
        action = toolCategoryToAction(cat);
        const brief = top.activeTool?.brief;
        bubbleText = brief
          ? `${toolCategoryLabel(cat)}：${brief.slice(0, 38)}`
          : `「${top.title}」${toolCategoryLabel(cat)}…`;
        break;
      }
      case 'thinking':
        action = internal?.justStarted ? 'wave' : 'think';
        bubbleText = internal?.justStarted
          ? `新会话「${top.title}」开工啦喵~`
          : `「${top.title}」正在思考中…`;
        break;
      case 'background':
        action = 'idle';
        bubbleText = `「${top.title}」后台任务还在跑喵~`;
        break;
    }

    return {
      action,
      phase: top.phase,
      bubbleText,
      unreadCount,
      activeCount,
      focusConversationId: top.conversationId,
      updatedAt: now
    };
  }
}
