import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  toolCategoryToAction,
  type AppSettings,
  type CardMainTab,
  type DashboardStats,
  type ManualActionId,
  type PetAction,
  type QuotaSnapshot,
  type ResolvedSkin,
  type StatusSnapshot
} from '@agpet/core';
import { BailongCard } from './components/BailongCard';
import { CapsuleBar } from './components/CapsuleBar';
import { DataCenterPanel } from './components/DataCenterPanel';
import { StarryCatgirl, type PetFacing } from './components/StarryCatgirl';
import { playPetSound } from './lib/sound';
import { THEMES } from './styles/themes';

const INITIAL_SNAPSHOT: StatusSnapshot = {
  sessions: [],
  mood: {
    action: 'idle',
    phase: 'idle',
    bubbleText: '',
    unreadCount: 0,
    activeCount: 0,
    updatedAt: Date.now()
  }
};

const PAT_LINES_ZH = [
  '唔…摸头的话头发会乱掉的喵 (///ω///)',
  '喵呜~ 再多摸两下也不是不行…',
  '耳朵很敏感的啦喵！✦'
];

const PAT_LINES_EN = [
  'Hey, you will mess up my hair! (///ω///)',
  'Mew~ a few more pats are fine...',
  'My ears are sensitive! ✦'
];

const IDLE_SLEEP_MS = 5 * 60 * 1000; // 5 minutes idle -> nap Zzz

function PetStage() {
  const [snapshot, setSnapshot] = useState<StatusSnapshot>(INITIAL_SNAPSHOT);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [skins, setSkins] = useState<ResolvedSkin[]>([]);
  const [dragging, setDragging] = useState(false);
  const [facing, setFacing] = useState<PetFacing>('front');
  const [customBubble, setCustomBubble] = useState<string | null>(null);
  const [heartBurst, setHeartBurst] = useState(false);
  const [walking, setWalking] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [cheerCalm, setCheerCalm] = useState(false);
  const [heldToolAction, setHeldToolAction] = useState<PetAction | null>(null);
  const toolHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastToolHoldRef = useRef<{ action: PetAction; until: number } | null>(null);
  const [requestedCardTab, setRequestedCardTab] = useState<{
    tab: CardMainTab;
    seq: number;
  } | null>(null);
  const [manualAction, setManualAction] = useState<{
    key: Exclude<ManualActionId, 'walk_left' | 'walk_right'>;
    seq: number;
  } | null>(null);
  const [manualWalking, setManualWalking] = useState<-1 | 1 | null>(null);
  const manualActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualWalkTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const manualSeqRef = useRef(0);

  const ignoreRef = useRef(true);
  const hoveredRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const heartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    fromPet: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, fromPet: false, lastX: 0, lastY: 0 });

  const setInteractive = useCallback((interactive: boolean) => {
    hoveredRef.current = interactive;
    const shouldIgnore = !interactive;
    if (ignoreRef.current === shouldIgnore) return;
    ignoreRef.current = shouldIgnore;
    window.agpet?.setIgnoreMouseEvents(shouldIgnore);
  }, []);

  const touchActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    setSleeping(false);
  }, []);

  const stopManualWalk = useCallback(() => {
    if (manualWalkTimerRef.current) {
      clearInterval(manualWalkTimerRef.current);
      manualWalkTimerRef.current = null;
    }
    setManualWalking(null);
    if (!dragStateRef.current.active) setFacing('front');
  }, []);

  const clearManualAction = useCallback(() => {
    if (manualActionTimerRef.current) {
      clearTimeout(manualActionTimerRef.current);
      manualActionTimerRef.current = null;
    }
    setManualAction(null);
  }, []);

  const startManualWalk = useCallback(
    (dir: -1 | 1) => {
      touchActivity();
      clearManualAction();
      stopManualWalk();
      setWalking(false);

      const CYCLE_MS = 3040;
      const ACTIVE_START_MS = 240;
      const ACTIVE_END_MS = 2520;
      const walkStartAt = performance.now();

      setManualWalking(dir);
      setFacing(dir < 0 ? 'left' : 'right');

      manualWalkTimerRef.current = setInterval(() => {
        const elapsed = performance.now() - walkStartAt;
        if (dragStateRef.current.active || elapsed >= CYCLE_MS) {
          stopManualWalk();
          return;
        }
        if (elapsed >= ACTIVE_START_MS && elapsed <= ACTIVE_END_MS) {
          window.agpet?.movePet(dir * 2, 0);
        }
      }, 40);
    },
    [touchActivity, clearManualAction, stopManualWalk]
  );

  useEffect(() => {
    window.agpet?.getStatus().then(setSnapshot).catch(() => {});
    window.agpet?.getStats().then(setStats).catch(() => {});
    window.agpet?.getSettings().then(setSettings).catch(() => {});
    window.agpet?.getSkins().then(setSkins).catch(() => {});

    const unStatus = window.agpet?.onStatusChanged((next) => {
      setSnapshot(next);
      if (next.mood.phase !== 'idle') {
        lastActivityRef.current = Date.now();
        setSleeping(false);
        setWalking(false);
      }
    });
    const unStats = window.agpet?.onStatsUpdated(setStats);
    const unSettings = window.agpet?.onSettingsChanged(setSettings);
    const unSound = window.agpet?.onPlaySound((kind) => {
      playPetSound(kind);
    });
    const unCardTab = window.agpet?.onCardTab((tab) => {
      touchActivity();
      manualSeqRef.current += 1;
      setRequestedCardTab({ tab, seq: manualSeqRef.current });
    });
    const unManualAction = window.agpet?.onManualAction((action) => {
      if (action === 'walk_left' || action === 'walk_right') {
        startManualWalk(action === 'walk_left' ? -1 : 1);
        return;
      }
      touchActivity();
      stopManualWalk();
      setWalking(false);
      if (manualActionTimerRef.current) {
        clearTimeout(manualActionTimerRef.current);
      }
      manualSeqRef.current += 1;
      setManualAction({ key: action, seq: manualSeqRef.current });
      // Safety fallback in case video 'ended' doesn't fire (e.g. interrupted by drag)
      manualActionTimerRef.current = setTimeout(() => {
        manualActionTimerRef.current = null;
        setManualAction(null);
      }, 3_800);
    });

    return () => {
      unStatus?.();
      unStats?.();
      unSettings?.();
      unSound?.();
      unCardTab?.();
      unManualAction?.();
      if (manualActionTimerRef.current) clearTimeout(manualActionTimerRef.current);
      if (manualWalkTimerRef.current) clearInterval(manualWalkTimerRef.current);
    };
  }, [touchActivity, startManualWalk, stopManualWalk]);

  useEffect(() => {
    let mounted = true;
    const refreshQuota = () => {
      window.agpet?.getQuota()
        .then((next) => { if (mounted) setQuota(next); })
        .catch(() => { if (mounted) setQuota(null); });
    };
    refreshQuota();
    const timer = setInterval(refreshQuota, 60_000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    window.agpet?.setSettings(patch).then(setSettings).catch(() => {});
  }, []);

  // Idle auto-collapse to capsule
  useEffect(() => {
    if (settings.autoCollapseSec <= 0 || settings.cardMode !== 'normal') return;
    const timer = setInterval(() => {
      if (hoveredRef.current || dragStateRef.current.active) {
        lastActivityRef.current = Date.now();
        return;
      }
      if (Date.now() - lastActivityRef.current >= settings.autoCollapseSec * 1000) {
        updateSettings({ cardMode: 'capsule' });
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [settings.autoCollapseSec, settings.cardMode, updateSettings]);

  // Auto-stop task completion cheer animation after 3 full 3.04s cycles (~9.15s, keep unread ! badge)
  useEffect(() => {
    if (snapshot.mood.action !== 'cheer') {
      setCheerCalm(false);
      return;
    }
    setCheerCalm(false);
    const timer = setTimeout(() => {
      setCheerCalm(true);
    }, 9_150);
    return () => clearTimeout(timer);
  }, [snapshot.mood.action, snapshot.mood.updatedAt, snapshot.mood.unreadCount]);

  // Hold fast tool actions (typing / read / browse / terminal) for at least one full 3.1s video cycle
  // when transitioning back to 'think', so quick read_file / edit_file calls play their full animation.
  // High-priority transitions (cheer / panic / idle / sleep) always interrupt immediately.
  useEffect(() => {
    const act = snapshot.mood.action;
    const isToolAct = act === 'typing' || act === 'read' || act === 'browse' || act === 'terminal';

    if (toolHoldTimerRef.current) {
      clearTimeout(toolHoldTimerRef.current);
      toolHoldTimerRef.current = null;
    }

    if (isToolAct) {
      lastToolHoldRef.current = { action: act, until: Date.now() + 3100 };
      setHeldToolAction(null);
      return;
    }

    if (act === 'think' && lastToolHoldRef.current) {
      const rem = lastToolHoldRef.current.until - Date.now();
      if (rem > 120) {
        setHeldToolAction(lastToolHoldRef.current.action);
        toolHoldTimerRef.current = setTimeout(() => {
          toolHoldTimerRef.current = null;
          lastToolHoldRef.current = null;
          setHeldToolAction(null);
        }, rem);
        return;
      }
    }

    lastToolHoldRef.current = null;
    setHeldToolAction(null);
  }, [snapshot.mood.action, snapshot.mood.updatedAt]);

  // Idle sleep timer (> 5 min completely idle) -> nap for 3 full 3.04s cycles, then wake back to idle and repeat
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        snapshot.mood.phase === 'idle' &&
        !walking &&
        !dragging &&
        !sleeping &&
        Date.now() - lastActivityRef.current > IDLE_SLEEP_MS
      ) {
        setSleeping(true);
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [snapshot.mood.phase, walking, dragging, sleeping]);

  // Wake up after 3 complete sleep cycles (3 * 3.04s = 9.12s; trigger handoff at 8.5s inside cycle #3
  // so StarryCatgirl's full-cycle lock finishes cycle #3 cleanly to frame 73, then returns to idle for another 5 min).
  useEffect(() => {
    if (!sleeping) return;
    const wakeTimer = setTimeout(() => {
      lastActivityRef.current = Date.now();
      setSleeping(false);
    }, 8_500);
    return () => clearTimeout(wakeTimer);
  }, [sleeping]);

  // Strictly idle check: autonomous walking is ONLY allowed when completely idle
  // (never during thinking / typing / reading / terminal / error / unread-done / headpat / napping / manual actions).
  const isStrictlyIdle =
    snapshot.mood.phase === 'idle' &&
    snapshot.mood.action === 'idle' &&
    snapshot.mood.activeCount === 0 &&
    snapshot.mood.unreadCount === 0 &&
    !heldToolAction &&
    !heartBurst &&
    !sleeping &&
    !manualAction &&
    !manualWalking &&
    !snapshot.sessions.some(
      (s) => s.phase === 'thinking' || s.phase === 'tool' || s.phase === 'error' || s.unreadDone
    );
  const isStrictlyIdleRef = useRef(isStrictlyIdle);
  isStrictlyIdleRef.current = isStrictlyIdle;

  // Autonomous patrol walk along screen edge ONLY when strictly idle & enabled
  useEffect(() => {
    if (!settings.petWalkEnabled || !settings.showPet || !isStrictlyIdle) {
      setWalking(false);
      if (!dragging) setFacing('front');
      return;
    }

    let cancelled = false;
    let stepTimer: ReturnType<typeof setInterval> | null = null;
    let dir: -1 | 1 = -1;

    const scheduleTimer = setInterval(async () => {
      if (
        cancelled ||
        stepTimer ||
        dragging ||
        hoveredRef.current ||
        !isStrictlyIdleRef.current ||
        settings.cardMode === 'normal'
      ) {
        return;
      }

      const bounds = await window.agpet?.getScreenBounds();
      if (!bounds || cancelled || !isStrictlyIdleRef.current || dragging || hoveredRef.current) {
        return;
      }

      const marginLeft = bounds.visLeft - bounds.workX;
      const marginRight = bounds.workX + bounds.workW - bounds.visRight;
      if (marginLeft < 160 && marginRight < 160) return;
      if (marginLeft < 160) dir = 1;
      else if (marginRight < 160) dir = -1;
      else dir = Math.random() > 0.5 ? 1 : -1;

      const availablePx = dir < 0 ? marginLeft : marginRight;
      // Walk for 1 or 2 full 3.04s walk cycles; only translate window during the active stepping phase
      // (240ms..2520ms inside each 3040ms cycle) so her feet never ice-skate while standing at start/end!
      const CYCLE_MS = 3040;
      const ACTIVE_START_MS = 240;
      const ACTIVE_END_MS = 2520;
      const activePxPerCycle = Math.floor(((ACTIVE_END_MS - ACTIVE_START_MS) / 40) * 2); // ~114px/cycle
      const maxCycles = Math.floor((availablePx - 4) / activePxPerCycle);
      if (maxCycles < 1) return;
      const cycles = maxCycles >= 2 && Math.random() > 0.45 ? 2 : 1;
      const totalWalkMs = cycles * CYCLE_MS;
      const walkStartAt = performance.now();

      setSleeping(false);
      setWalking(true);
      setFacing(dir < 0 ? 'left' : 'right');

      stepTimer = setInterval(() => {
        const elapsed = performance.now() - walkStartAt;
        if (
          cancelled ||
          dragging ||
          hoveredRef.current ||
          !isStrictlyIdleRef.current ||
          elapsed >= totalWalkMs
        ) {
          if (stepTimer) clearInterval(stepTimer);
          stepTimer = null;
          setWalking(false);
          setFacing('front');
          return;
        }
        const inCycle = elapsed % CYCLE_MS;
        if (inCycle >= ACTIVE_START_MS && inCycle <= ACTIVE_END_MS) {
          window.agpet?.movePet(dir * 2, 0);
        }
      }, 40);
    }, 14_000);

    return () => {
      cancelled = true;
      clearInterval(scheduleTimer);
      if (stepTimer) clearInterval(stepTimer);
      setWalking(false);
      if (!dragStateRef.current.active) setFacing('front');
    };
  }, [
    settings.petWalkEnabled,
    settings.showPet,
    settings.cardMode,
    dragging,
    isStrictlyIdle
  ]);

  // Global mousemove/mouseup for smooth window dragging
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const ds = dragStateRef.current;
      if (!ds.active) return;
      const dx = e.screenX - ds.lastX;
      const dy = e.screenY - ds.lastY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        ds.moved = true;
        ds.lastX = e.screenX;
        ds.lastY = e.screenY;
        if (ds.fromPet) {
          if (dx < -2) setFacing('left');
          else if (dx > 2) setFacing('right');
        }
        window.agpet?.movePet(dx, dy);
      }
    };
    const onMouseUp = () => {
      const ds = dragStateRef.current;
      if (!ds.active) return;
      const wasMoved = ds.moved;
      const fromPet = ds.fromPet;
      ds.active = false;
      ds.moved = false;
      ds.fromPet = false;
      setDragging(false);
      setFacing('front');
      if (!wasMoved && fromPet) {
        touchActivity();
        updateSettings({
          cardMode: settings.cardMode === 'normal' ? 'capsule' : 'normal'
        });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [settings.cardMode, updateSettings, touchActivity]);

  const startDrag = (e: React.MouseEvent, fromPet: boolean) => {
    if (e.button !== 0) return;
    touchActivity();
    setWalking(false);
    stopManualWalk();
    clearManualAction();
    setInteractive(true);
    dragStateRef.current = {
      active: true,
      moved: false,
      fromPet,
      lastX: e.screenX,
      lastY: e.screenY
    };
    setDragging(true);
  };

  const triggerReaction = (lines: string[], playPatTone: boolean) => {
    touchActivity();
    const line = lines[Math.floor(Math.random() * lines.length)];
    setCustomBubble(line);
    setHeartBurst(true);
    if (playPatTone && settings.soundEnabled && !settings.dndEnabled) {
      playPetSound('pat');
    }
    if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    heartTimerRef.current = setTimeout(() => setHeartBurst(false), 3050);
    bubbleTimerRef.current = setTimeout(() => setCustomBubble(null), 3600);
  };

  const handleHeadpat = () => {
    triggerReaction(settings.language === 'en' ? PAT_LINES_EN : PAT_LINES_ZH, true);
  };

  const handleClickUnread = useCallback(() => {
    touchActivity();
    const unreadSession = snapshot.sessions.find((s) => s.unreadDone);
    const targetId = unreadSession?.conversationId ?? snapshot.mood.focusConversationId;
    if (targetId) {
      window.agpet.focusAntigravity(targetId).catch(() => {});
    } else {
      window.agpet.focusAntigravity().catch(() => {});
    }
  }, [snapshot, touchActivity]);

  const handleClickError = useCallback(() => {
    touchActivity();
    const errSession = snapshot.sessions.find((s) => s.phase === 'error');
    const targetId = errSession?.conversationId ?? snapshot.mood.focusConversationId;
    if (targetId) {
      window.agpet.focusAntigravity(targetId).catch(() => {});
    } else {
      window.agpet.focusAntigravity().catch(() => {});
    }
  }, [snapshot, touchActivity]);

  const toggleOrbWindow = useCallback(() => {
    touchActivity();
    updateSettings({
      orbWindow: settings.orbWindow === 'weekly' ? '5h' : 'weekly'
    });
  }, [settings.orbWindow, touchActivity, updateSettings]);

  const theme = THEMES[settings.theme];
  const isExpanded = settings.cardMode === 'normal';
  const activeSkin = skins.find((s) => s.id === settings.skinId) ?? skins[0] ?? null;

  const petColumnWidth = settings.showPet ? 244 : 0;
  const cardRightPx = settings.showPet
    ? Math.round(petColumnWidth / 2 + 8 + 57 * settings.petScale + 28)
    : 10;

  // If completion cheer has calmed down after 10s, fall back to any still-running session's action
  // (e.g. 2 sessions were running, 1 finished, 1 still active -> show active session instead of idle).
  const activeFallbackAction: PetAction = (() => {
    const running = snapshot.sessions.find(
      (s) => s.phase === 'tool' || s.phase === 'thinking'
    );
    if (!running) return 'idle';
    if (running.phase === 'tool') {
      return toolCategoryToAction(running.activeTool?.category ?? 'other');
    }
    return 'think';
  })();

  const displayedAction: PetAction = heartBurst
    ? 'cheer'
    : snapshot.mood.action === 'cheer' && cheerCalm
      ? activeFallbackAction
      : snapshot.mood.action === 'think' && heldToolAction
        ? heldToolAction
        : snapshot.mood.phase === 'idle' && sleeping
          ? 'sleep'
          : snapshot.mood.action;

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onMouseLeave={() => {
        if (!dragStateRef.current.active) setInteractive(false);
      }}
    >
      {/* Expanded Bailong Card */}
      <div
        className={`card-morph absolute bottom-2 ${
          isExpanded
            ? 'card-morph-open pointer-events-auto'
            : 'card-morph-closed pointer-events-none'
        }`}
        style={{ right: `${cardRightPx}px` }}
        onMouseEnter={() => {
          if (isExpanded) {
            touchActivity();
            setInteractive(true);
          }
        }}
        onMouseMove={() => {
          if (isExpanded && !hoveredRef.current) {
            setInteractive(true);
          }
        }}
        onMouseLeave={() => {
          if (!dragStateRef.current.active) setInteractive(false);
        }}
      >
        <BailongCard
          snapshot={snapshot}
          stats={stats}
          settings={settings}
          theme={theme}
          onUpdateSettings={updateSettings}
          onRefresh={() => {
            window.agpet.refreshStats().then(setStats).catch(() => {});
          }}
          onCollapse={() => {
            updateSettings({ cardMode: 'capsule' });
            setInteractive(false);
          }}
          onDragStart={(e) => startDrag(e, false)}
          onFocusSession={(id) => {
            window.agpet.focusAntigravity(id).catch(() => {});
          }}
          onMarkRead={(id) => {
            window.agpet.markRead(id).then(setSnapshot).catch(() => {});
          }}
          onOpenPanel={(tab) => {
            window.agpet.openPanel(tab).catch(() => {});
          }}
          onRunDemo={() => {
            window.agpet.runDemo().catch(() => {});
          }}
          requestedTab={requestedCardTab}
        />
      </div>

      {/* Standalone Capsule when in Card-Only mode */}
      {!settings.showPet && (
        <div
          className={`capsule-morph absolute bottom-3 right-3 ${
            !isExpanded
              ? 'capsule-morph-open pointer-events-auto'
              : 'capsule-morph-closed pointer-events-none'
          }`}
          onMouseEnter={() => {
            if (!isExpanded) setInteractive(true);
          }}
          onMouseLeave={() => {
            if (!dragStateRef.current.active) setInteractive(false);
          }}
        >
          <CapsuleBar
            snapshot={snapshot}
            quota={quota}
            settings={settings}
            theme={theme}
            onExpand={() => updateSettings({ cardMode: 'normal' })}
            onDragStart={(e) => startDrag(e, false)}
            onToggleOrbWindow={toggleOrbWindow}
          />
        </div>
      )}

      {/* Stationary Right Anchor: HD Catgirl + Overhead Capsule */}
      {settings.showPet && (
        <div
          className="pointer-events-none absolute bottom-2 right-2 flex flex-col items-center justify-end"
          style={{ width: `${petColumnWidth}px` }}
        >
          {customBubble && (
            <button
              type="button"
              onClick={() => setCustomBubble(null)}
              onMouseEnter={() => setInteractive(true)}
              onMouseLeave={() => {
                if (!dragStateRef.current.active) setInteractive(false);
              }}
              className="pointer-events-auto mb-1.5 max-w-[200px] rounded-2xl border px-2.5 py-1.5 text-left text-[11px] leading-snug shadow-lg backdrop-blur-xl"
              style={{
                backgroundColor: theme.cardBg,
                borderColor: theme.cardBorder,
                color: theme.textPrimary
              }}
            >
              {customBubble}
            </button>
          )}

          {/* Overhead Capsule */}
          <div
            className={`capsule-morph relative z-20 mb-1.5 ${
              !isExpanded
                ? 'capsule-morph-open pointer-events-auto'
                : 'capsule-morph-closed pointer-events-none'
            }`}
            onMouseEnter={() => {
              if (!isExpanded) {
                setInteractive(true);
              }
            }}
            onMouseMove={() => {
              if (!isExpanded && !hoveredRef.current) {
                setInteractive(true);
              }
            }}
            onMouseLeave={() => {
              if (!dragStateRef.current.active) setInteractive(false);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              ignoreRef.current = true;
              hoveredRef.current = false;
              window.agpet?.showPetContextMenu();
            }}
          >
            <CapsuleBar
              snapshot={snapshot}
              quota={quota}
              settings={settings}
              theme={theme}
              onExpand={() => {
                touchActivity();
                updateSettings({ cardMode: 'normal' });
              }}
              onDragStart={(e) => startDrag(e, false)}
              onToggleOrbWindow={toggleOrbWindow}
              interactive={!isExpanded}
            />
          </div>

          <div
            onMouseEnter={() => {
              setInteractive(true);
            }}
            onMouseMove={() => {
              if (!hoveredRef.current) setInteractive(true);
            }}
            onMouseLeave={() => {
              if (!dragStateRef.current.active) setInteractive(false);
            }}
            onMouseDown={(e) => startDrag(e, true)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              ignoreRef.current = true;
              hoveredRef.current = false;
              window.agpet?.showPetContextMenu();
            }}
            className={`pointer-events-auto cursor-grab select-none ${
              dragging ? 'cursor-grabbing' : ''
            }`}
            title={
              settings.language === 'en'
                ? 'Click: toggle card · Right-click: menu · Rub head: headpat · Drag: move'
                : '单击展开/收起 · 右键打开菜单 · 摸头触发害羞 · 拖动移动'
            }
          >
            <StarryCatgirl
              action={displayedAction}
              unreadCount={snapshot.mood.unreadCount}
              dragging={dragging}
              facing={dragging || (walking && isStrictlyIdle) || Boolean(manualWalking) ? facing : 'front'}
              scale={settings.petScale}
              heartBurst={heartBurst}
              walking={walking && isStrictlyIdle}
              manualWalk={Boolean(manualWalking)}
              manualActionKey={manualAction?.key ?? null}
              manualActionSeq={manualAction?.seq ?? 0}
              onManualActionDone={clearManualAction}
              skin={activeSkin}
              language={settings.language}
              onHeadpat={handleHeadpat}
              onClickUnread={handleClickUnread}
              onClickError={handleClickError}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function App() {
  const hash = window.location.hash || '#/pet';
  if (hash.startsWith('#/panel')) {
    const queryIdx = hash.indexOf('?');
    const params = queryIdx >= 0 ? new URLSearchParams(hash.slice(queryIdx + 1)) : null;
    const tab = params?.get('tab') || 'overview';
    return <DataCenterPanel initialTab={tab} />;
  }
  return <PetStage />;
}
