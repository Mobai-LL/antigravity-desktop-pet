import { useEffect, useRef, useState } from 'react';
import type { LanguageCode, PetAction, ResolvedSkin } from '@agpet/core';
import { getTranslations } from '../i18n';

export type PetFacing = 'front' | 'left' | 'right' | 'back';

interface StarryCatgirlProps {
  action: PetAction;
  unreadCount: number;
  dragging: boolean;
  facing?: PetFacing;
  scale?: number;
  heartBurst?: boolean;
  walking?: boolean;
  manualWalk?: boolean;
  manualActionKey?: string | null;
  manualActionSeq?: number;
  onManualActionDone?: () => void;
  skin?: ResolvedSkin | null;
  language?: LanguageCode;
  onHeadpat?: () => void;
  onClickUnread?: () => void;
  onClickError?: () => void;
}

const MANUAL_ACTION_LABEL: Record<string, { zh: string; en: string; color: string }> = {
  idle_alt: { zh: '伸懒腰中~', en: 'Stretching ~', color: '#C4B5FD' },
  idle_alt_2: { zh: '玩小星星~', en: 'Star Play ~', color: '#F5D27A' },
  idle_alt_3: { zh: '招手打招呼~', en: 'Waving ~', color: '#F6A8D8' },
  cheer: { zh: '开心欢呼~', en: 'Cheering!', color: '#F5D27A' },
  think: { zh: '认真思考中', en: 'Thinking...', color: '#F5D27A' },
  typing: { zh: '写代码中', en: 'Writing code', color: '#9FE3F5' },
  terminal: { zh: '运行命令', en: 'Running cmd', color: '#86EFAC' },
  read: { zh: '查资料中', en: 'Reading docs', color: '#C4B5FD' },
  sleep: { zh: '打盹中...', en: 'Napping...', color: '#A5B4FC' },
  panic: { zh: '惊慌失措!', en: 'Panicking!', color: '#FB7185' }
};

const ACTION_COLOR: Record<PetAction, string> = {
  idle: '#9FE3F5',
  sleep: '#A5B4FC',
  wave: '#F6A8D8',
  think: '#F5D27A',
  typing: '#9FE3F5',
  terminal: '#86EFAC',
  read: '#C4B5FD',
  browse: '#67E8F9',
  summon: '#F5D27A',
  wait: '#FDE047',
  panic: '#FB7185',
  cheer: '#F5D27A',
  drag: '#F6A8D8'
};

// Note: turnaround's LEFT panel shows her left profile (facing right);
// RIGHT panel shows her right profile (facing left).
const FALLBACK_SPRITE: Record<PetFacing, string> = {
  front: './sprites/front.png',
  left: './sprites/right.png',
  right: './sprites/left.png',
  back: './sprites/back.png'
};

export function StarryCatgirl({
  action,
  unreadCount,
  dragging,
  facing = 'front',
  scale = 1,
  heartBurst = false,
  walking = false,
  manualWalk = false,
  manualActionKey = null,
  manualActionSeq = 0,
  onManualActionDone,
  skin = null,
  language = 'zh-CN',
  onHeadpat,
  onClickUnread,
  onClickError
}: StarryCatgirlProps) {
  const t = getTranslations(language);
  const effectiveAction: PetAction = dragging ? 'drag' : action;
  const effectiveWalking =
    !dragging &&
    !heartBurst &&
    !manualActionKey &&
    (manualWalk || (walking && effectiveAction === 'idle'));
  const manualMeta = !dragging && manualActionKey ? MANUAL_ACTION_LABEL[manualActionKey] : undefined;
  const badgeColor = manualMeta?.color ?? ACTION_COLOR[effectiveAction] ?? ACTION_COLOR.idle;
  const badgeLabel = heartBurst
    ? language === 'en'
      ? 'Happy ~'
      : '蹭蹭中~'
    : manualMeta
      ? language === 'en'
        ? manualMeta.en
        : manualMeta.zh
      : effectiveWalking
        ? language === 'en'
          ? 'Strolling'
          : '散步巡逻中'
        : t.actions[effectiveAction] ?? t.actions.idle;

  // Resolve frame animation if custom skin defines frames for current action/walk
  const actionKey = effectiveWalking
    ? facing === 'left'
      ? 'walk_left'
      : 'walk_right'
    : effectiveAction;
  const actionFrames = skin?.actions?.[actionKey];
  const rawActionVideo =
    !dragging && (facing === 'front' || effectiveWalking) ? actionFrames?.video : undefined;
  const manualVideoUrl =
    !dragging && manualActionKey ? skin?.actions?.[manualActionKey]?.video : undefined;
  const idleVideoUrl = skin?.actions?.idle?.video;

  // Periodic playback pacing:
  // - think / summon / wait: play 1 full cycle immediately, then rest 10s in idle breathing before next cycle
  // - read / browse / typing / terminal: loop continuously for the entire duration of active tool execution
  //   (still finishes the full 3s cycle gracefully once the tool finishes)
  const periodicRestMs =
    rawActionVideo && idleVideoUrl && rawActionVideo !== idleVideoUrl
      ? effectiveAction === 'think' || effectiveAction === 'summon' || effectiveAction === 'wait'
        ? 10_000
        : 0
      : 0;
  const isThinkGroup =
    effectiveAction === 'think' || effectiveAction === 'summon' || effectiveAction === 'wait';
  const [periodicResting, setPeriodicResting] = useState(false);
  const periodicRestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastThinkEndedAtRef = useRef<number>(0);

  useEffect(() => {
    if (effectiveAction === 'idle' || effectiveAction === 'sleep') {
      lastThinkEndedAtRef.current = 0;
    }
  }, [effectiveAction]);

  useEffect(() => {
    if (periodicRestTimerRef.current) {
      clearTimeout(periodicRestTimerRef.current);
      periodicRestTimerRef.current = null;
    }
    if (periodicRestMs <= 0) {
      setPeriodicResting(false);
      return;
    }
    // Only 'think' enforces its 10s cooldown across brief tool hops; read/typing always play immediately.
    if (isThinkGroup) {
      const elapsed = Date.now() - lastThinkEndedAtRef.current;
      if (lastThinkEndedAtRef.current > 0 && elapsed < periodicRestMs) {
        setPeriodicResting(true);
        periodicRestTimerRef.current = setTimeout(() => {
          periodicRestTimerRef.current = null;
          setPeriodicResting(false);
        }, periodicRestMs - elapsed);
        return () => {
          if (periodicRestTimerRef.current) {
            clearTimeout(periodicRestTimerRef.current);
            periodicRestTimerRef.current = null;
          }
        };
      }
    }
    setPeriodicResting(false);
    return () => {
      if (periodicRestTimerRef.current) {
        clearTimeout(periodicRestTimerRef.current);
        periodicRestTimerRef.current = null;
      }
    };
  }, [periodicRestMs, isThinkGroup, rawActionVideo]);

  const handlePeriodicVideoEnded = () => {
    if (periodicRestMs <= 0) return;
    if (isThinkGroup) {
      lastThinkEndedAtRef.current = Date.now();
    }
    setPeriodicResting(true);
    if (periodicRestTimerRef.current) clearTimeout(periodicRestTimerRef.current);
    periodicRestTimerRef.current = setTimeout(() => {
      periodicRestTimerRef.current = null;
      setPeriodicResting(false);
    }, periodicRestMs);
  };

  // Optional idle fidget videos (any skin.actions key starting with 'idle_alt', e.g. idle_alt, idle_alt_2)
  // During the 5-minute pre-sleep idle window, randomly play one full cycle every 45~75s, then return to idle.webm.
  const idleAltVideos = (() => {
    if (!skin) return [] as string[];
    const list: string[] = [];
    for (const [key, def] of Object.entries(skin.actions)) {
      if (key.startsWith('idle_alt') && def.video) {
        list.push(def.video);
      }
    }
    return list;
  })();
  const [activeIdleAlt, setActiveIdleAlt] = useState<string | null>(null);
  const lastIdleAltRef = useRef<string | null>(null);
  const idleAltTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canRunIdleAlt =
    !dragging &&
    !effectiveWalking &&
    !heartBurst &&
    !manualVideoUrl &&
    facing === 'front' &&
    effectiveAction === 'idle' &&
    idleAltVideos.length > 0;

  useEffect(() => {
    if (idleAltTimerRef.current) {
      clearTimeout(idleAltTimerRef.current);
      idleAltTimerRef.current = null;
    }
    if (!canRunIdleAlt) {
      setActiveIdleAlt(null);
      return;
    }
    if (activeIdleAlt) return; // wait for current one-shot fidget to finish

    const delayMs = 45_000 + Math.floor(Math.random() * 30_000); // 45s ~ 75s
    idleAltTimerRef.current = setTimeout(() => {
      idleAltTimerRef.current = null;
      const pool =
        idleAltVideos.length > 1
          ? idleAltVideos.filter((v) => v !== lastIdleAltRef.current)
          : idleAltVideos;
      const pick = pool[Math.floor(Math.random() * pool.length)] ?? idleAltVideos[0];
      lastIdleAltRef.current = pick;
      setActiveIdleAlt(pick);
    }, delayMs);

    return () => {
      if (idleAltTimerRef.current) {
        clearTimeout(idleAltTimerRef.current);
        idleAltTimerRef.current = null;
      }
    };
  }, [canRunIdleAlt, activeIdleAlt, idleAltVideos.length]);

  const handleIdleAltEnded = () => {
    setActiveIdleAlt(null);
  };

  const liveDesiredVideo = activeIdleAlt
    ? activeIdleAlt
    : periodicRestMs > 0 && periodicResting && idleVideoUrl
      ? idleVideoUrl
      : rawActionVideo;

  const desiredVideo = manualVideoUrl ?? liveDesiredVideo;

  const walkVideoUrls = new Set<string>(
    [skin?.actions?.walk_left?.video, skin?.actions?.walk_right?.video].filter(
      (u): u is string => Boolean(u)
    )
  );

  // Collect every unique video URL declared by the active skin so all action videos stay mounted
  // and preloaded, giving 0ms flicker-free transitions between idle/think/typing/terminal/cheer/etc.
  const allSkinVideoUrls = (() => {
    if (!skin) return [] as string[];
    const seen = new Set<string>();
    for (const def of Object.values(skin.actions)) {
      if (def.video) seen.add(def.video);
    }
    return Array.from(seen);
  })();

  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const desiredVideoRef = useRef<string | undefined>(desiredVideo);
  desiredVideoRef.current = desiredVideo;
  const liveDesiredVideoRef = useRef<string | undefined>(liveDesiredVideo);
  liveDesiredVideoRef.current = liveDesiredVideo;

  // Full-cycle completion lock: any non-idle 3s action clip (think / read / typing / terminal /
  // cheer / panic / sleep / idle_alt / manual actions) ALWAYS finishes its full 3s animation cycle back to the
  // neutral standing frame before handing off to the next desiredVideo (except dragging / hover-stopped walk).
  const [playingVideo, setPlayingVideo] = useState<string | undefined>(desiredVideo);
  const finishSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastManualSeqRef = useRef<number>(0);

  // Explicit manual action click starts immediately from frame 0 (even when repeating the same clip)
  useEffect(() => {
    if (!manualVideoUrl || manualActionSeq <= 0 || manualActionSeq === lastManualSeqRef.current) {
      return;
    }
    lastManualSeqRef.current = manualActionSeq;
    if (finishSafetyTimerRef.current) {
      clearTimeout(finishSafetyTimerRef.current);
      finishSafetyTimerRef.current = null;
    }
    const el = videoRefs.current.get(manualVideoUrl);
    if (el) {
      try {
        el.currentTime = 0;
        el.play().catch(() => {});
      } catch {
        // ignore
      }
    }
    setPlayingVideo(manualVideoUrl);
  }, [manualVideoUrl, manualActionSeq]);

  useEffect(() => {
    if (finishSafetyTimerRef.current) {
      clearTimeout(finishSafetyTimerRef.current);
      finishSafetyTimerRef.current = null;
    }

    if (desiredVideo === playingVideo) return;

    const currentEl = playingVideo ? videoRefs.current.get(playingVideo) : undefined;
    const isCurrentIdle = Boolean(playingVideo && playingVideo === idleVideoUrl);
    const isStoppedWalk = Boolean(playingVideo && walkVideoUrls.has(playingVideo) && !effectiveWalking);
    const notActivelyMidClip =
      !currentEl || currentEl.ended || currentEl.paused || currentEl.currentTime < 0.08;

    if (dragging || !playingVideo || isCurrentIdle || isStoppedWalk || notActivelyMidClip) {
      setPlayingVideo(desiredVideo);
      return;
    }

    // Current 3s clip is mid-flight: let its loop turn off so onEnded switches cleanly at frame 73.
    // Safety fallback guarantees we never stall even if a codec fails to emit 'ended'.
    finishSafetyTimerRef.current = setTimeout(() => {
      finishSafetyTimerRef.current = null;
      setPlayingVideo(desiredVideoRef.current);
    }, 3600);

    return () => {
      if (finishSafetyTimerRef.current) {
        clearTimeout(finishSafetyTimerRef.current);
        finishSafetyTimerRef.current = null;
      }
    };
  }, [desiredVideo, playingVideo, dragging, effectiveWalking, idleVideoUrl]);

  const handleVideoEnded = (url: string) => {
    if (url !== playingVideo) return;
    if (finishSafetyTimerRef.current) {
      clearTimeout(finishSafetyTimerRef.current);
      finishSafetyTimerRef.current = null;
    }

    if (manualVideoUrl && url === manualVideoUrl) {
      onManualActionDone?.();
      setPlayingVideo(liveDesiredVideoRef.current);
      return;
    }

    if (activeIdleAlt && url === activeIdleAlt) {
      handleIdleAltEnded();
      setPlayingVideo(idleVideoUrl ?? desiredVideoRef.current);
      return;
    }

    const latestDesired = desiredVideoRef.current;
    if (latestDesired === url && periodicRestMs > 0 && url === rawActionVideo) {
      handlePeriodicVideoEnded();
      setPlayingVideo(idleVideoUrl ?? latestDesired);
      return;
    }

    setPlayingVideo(latestDesired);
  };

  const actionVideo = playingVideo;
  const hasRealFrames = !actionVideo && Boolean(actionFrames && actionFrames.frames.length > 1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);

  // Play only the currently active WebM video and pause all others.
  // Pre-rewind inactive action clips to t=0 while invisible (opacity-0) so frame 0 is already
  // GPU-decoded when revealed — eliminates any 1-2 frame blink-out during action transitions!
  useEffect(() => {
    for (const [url, el] of videoRefs.current.entries()) {
      if (url === actionVideo) {
        if (el.ended) {
          try {
            el.currentTime = 0;
          } catch {
            // ignore
          }
        }
        el.play().catch(() => {});
      } else {
        el.pause();
        if (url !== idleVideoUrl && el.readyState >= 1 && el.currentTime > 0.02) {
          try {
            el.currentTime = 0;
          } catch {
            // ignore before metadata loaded
          }
        }
      }
    }
  }, [actionVideo, idleVideoUrl]);

  // Preload and GPU-decode all skin images into a persistent Map so frames NEVER re-fetch or stutter
  useEffect(() => {
    if (!skin) return;
    let cancelled = false;
    const urls = new Set<string>([
      skin.views.front,
      skin.views.back,
      skin.views.left,
      skin.views.right
    ]);
    for (const def of Object.values(skin.actions)) {
      for (const f of def.frames) urls.add(f);
    }

    const cache = imageCacheRef.current;
    const pending: Promise<void>[] = [];
    for (const url of urls) {
      if (cache.has(url)) continue;
      const img = new Image();
      img.src = url;
      pending.push(
        img
          .decode()
          .then(() => {
            if (!cancelled) cache.set(url, img);
          })
          .catch(() => {
            if (!cancelled && img.complete && img.naturalWidth > 0) {
              cache.set(url, img);
            }
          })
      );
    }

    if (pending.length > 0) {
      Promise.all(pending).then(() => {
        if (!cancelled) setCacheVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [skin]);

  // Render multi-frame animations directly onto a DPR-crisp <canvas> locked to VSync
  useEffect(() => {
    if (!hasRealFrames || !actionFrames) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const frames = actionFrames.frames;
    const total = frames.length;
    const frameDuration = 1000 / Math.max(1, actionFrames.fps || 12);
    const displayH = Math.round(215 * scale);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const drawFrame = (idx: number) => {
      const img = imageCacheRef.current.get(frames[idx]);
      if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return;
      const displayW = Math.round((img.naturalWidth / img.naturalHeight) * displayH);
      const targetW = Math.round(displayW * dpr);
      const targetH = Math.round(displayH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${displayW}px`;
        canvas.style.height = `${displayH}px`;
      }
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);
    };

    drawFrame(0);
    let rafId = 0;
    const startTs = performance.now();
    let lastShown = 0;

    const tick = (now: number) => {
      const rawIdx = Math.floor((now - startTs) / frameDuration);
      const nextIdx = actionFrames.loop ? rawIdx % total : Math.min(total - 1, rawIdx);
      if (nextIdx !== lastShown) {
        lastShown = nextIdx;
        drawFrame(nextIdx);
      }
      if (actionFrames.loop || nextIdx < total - 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasRealFrames, actionFrames, scale, cacheVersion]);

  const staticSpriteSrc = (() => {
    if (skin) {
      if (facing === 'left') return skin.views.right;
      if (facing === 'right') return skin.views.left;
      if (facing === 'back') return skin.views.back;
      return skin.views.front;
    }
    return FALLBACK_SPRITE[facing];
  })();

  // Headpat detector: detects gentle left-right rubbing across the top 38% (head/ears)
  const patRef = useRef<{ lastX: number; lastDir: number; flips: number; lastAt: number }>({
    lastX: 0,
    lastDir: 0,
    flips: 0,
    lastAt: 0
  });

  const handleHeadMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragging || !onHeadpat) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (relY > 0.50) return; // head/ears region

    const now = Date.now();
    const state = patRef.current;
    if (now - state.lastAt > 900) {
      state.flips = 0;
      state.lastDir = 0;
      state.lastX = e.clientX;
      state.lastAt = now;
      return;
    }
    const dx = e.clientX - state.lastX;
    if (Math.abs(dx) < 6) return;
    const dir = dx > 0 ? 1 : -1;
    state.lastX = e.clientX;
    state.lastAt = now;

    if (state.lastDir !== 0 && dir !== state.lastDir) {
      state.flips += 1;
      if (state.flips >= 3) {
        state.flips = 0;
        onHeadpat();
      }
    }
    state.lastDir = dir;
  };

  const motionClass =
    effectiveAction === 'panic'
      ? 'anim-panic'
      : actionVideo || hasRealFrames
        ? ''
        : effectiveAction === 'cheer' || effectiveAction === 'wave'
          ? 'anim-cheer'
          : effectiveWalking
            ? 'anim-walk'
            : effectiveAction === 'typing' || effectiveAction === 'terminal'
              ? 'anim-work'
              : effectiveAction === 'drag'
                ? 'anim-drag'
                : 'anim-breathe';

  // Keep character aligned with overhead capsule; dock transform is applied to the whole column in App.tsx
  return (
    <div
      className="relative flex flex-col items-center"
      onMouseMove={handleHeadMouseMove}
    >
      {/* Unread completion badge — click to jump to Antigravity & acknowledge */}
      {unreadCount > 0 && (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClickUnread?.();
          }}
          title={
            language === 'en'
              ? 'Click to open Antigravity & mark done'
              : '点击跳转 Antigravity 会话并确认完成'
          }
          className="anim-unread absolute right-1 top-10 z-20 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-amber-200 bg-gradient-to-br from-rose-500 to-amber-400 text-sm font-black text-white shadow-[0_0_14px_rgba(245,210,122,0.9)] transition-transform hover:scale-110 active:scale-95"
        >
          !
        </button>
      )}

      {/* Subtle status sparkles around character (only for static/fallback sprites; WebM videos have drawn sparkles) */}
      {!actionVideo && (effectiveAction === 'cheer' || effectiveAction === 'think' || effectiveAction === 'summon') && (
        <div className="pointer-events-none absolute inset-0 z-10">
          <span className="anim-twinkle absolute left-2 top-6 text-sm text-star-gold">✦</span>
          <span
            className="anim-twinkle absolute right-2 top-12 text-xs text-star-cyan"
            style={{ animationDelay: '0.6s' }}
          >
            ✦
          </span>
          <span
            className="anim-twinkle absolute bottom-12 left-3 text-xs text-star-pink"
            style={{ animationDelay: '1.1s' }}
          >
            ★
          </span>
        </div>
      )}

      {/* Sleeping Zzz bubble */}
      {(effectiveAction === 'sleep' || (!dragging && manualActionKey === 'sleep')) && (
        <div className="pointer-events-none absolute right-2 top-3 z-20 flex flex-col items-end font-bold text-indigo-200 drop-shadow">
          <span className="anim-zzz text-sm">Z</span>
          <span className="anim-zzz -mt-1 mr-2 text-xs" style={{ animationDelay: '0.5s' }}>
            z
          </span>
          <span className="anim-zzz -mt-1 mr-4 text-[10px]" style={{ animationDelay: '1s' }}>
            z
          </span>
        </div>
      )}

      {effectiveAction === 'panic' && (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            (onClickError ?? onClickUnread)?.();
          }}
          title={
            language === 'en'
              ? 'Error occurred — click to open Antigravity & dismiss'
              : '会话报错 — 点击跳转 Antigravity 并消除提示'
          }
          className="absolute right-2 top-8 z-20 cursor-pointer text-lg font-black text-rose-400 drop-shadow transition-transform hover:scale-125 active:scale-95"
        >
          💦
        </button>
      )}

      {heartBurst && (
        <div className="pointer-events-none absolute -top-2 z-20 flex gap-1 text-sm text-pink-400 drop-shadow">
          <span className="animate-bounce">♥</span>
          <span className="animate-bounce" style={{ animationDelay: '0.12s' }}>
            ✦
          </span>
          <span className="animate-bounce" style={{ animationDelay: '0.24s' }}>
            ♥
          </span>
        </div>
      )}

      {/* Transparent WebM Video / Pre-Decoded Canvas Frames / Static HD Sprite */}
      <div
        className={`relative flex items-end justify-center px-2 pt-2 ${motionClass}`}
        style={
          actionVideo
            ? { marginTop: `${-Math.round(34 * scale)}px` }
            : undefined
        }
      >
        {allSkinVideoUrls.length > 0 && (
          <div
            className={`relative ${actionVideo ? '' : 'hidden'}`}
            style={{
              height: `${Math.round(258 * scale)}px`,
              width: `${Math.round(258 * scale * (536 / 560))}px`
            }}
          >
            {allSkinVideoUrls.map((url) => {
              const isActive = actionVideo === url;
              const isManualClipActive = Boolean(manualVideoUrl && manualVideoUrl === url);
              const isIdleAltActive = Boolean(activeIdleAlt && activeIdleAlt === url);
              const isPeriodicClipActive =
                !isManualClipActive &&
                !isIdleAltActive &&
                periodicRestMs > 0 &&
                !periodicResting &&
                url === rawActionVideo;
              const waitingToHandOff = isActive && desiredVideo !== url;
              const playOnce =
                isManualClipActive || isIdleAltActive || isPeriodicClipActive || waitingToHandOff;
              return (
                <video
                  key={url}
                  ref={(el) => {
                    if (el) videoRefs.current.set(url, el);
                    else videoRefs.current.delete(url);
                  }}
                  src={url}
                  preload="auto"
                  autoPlay={isActive}
                  loop={!playOnce}
                  onEnded={() => handleVideoEnded(url)}
                  muted
                  playsInline
                  disablePictureInPicture
                  className={`pointer-events-none absolute inset-0 h-full w-full select-none object-contain ${
                    isActive ? 'z-10 opacity-100' : 'z-0 opacity-0'
                  }`}
                />
              );
            })}
          </div>
        )}
        {!actionVideo &&
          (hasRealFrames ? (
            <canvas
              ref={canvasRef}
              className="pointer-events-none select-none"
              style={{
                height: `${Math.round(215 * scale)}px`
              }}
            />
          ) : (
            <img
              src={staticSpriteSrc}
              alt={skin?.name ?? '星空猫娘'}
              draggable={false}
              className="pointer-events-none w-auto select-none object-contain"
              style={{
                height: `${Math.round(215 * scale)}px`
              }}
            />
          ))}
      </div>

      {/* Compact status pill beneath feet */}
      <div className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-purple-300/35 bg-[#1B1338]/85 px-2.5 py-0.5 text-[11px] font-medium text-purple-100 shadow-lg backdrop-blur-md">
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: badgeColor, boxShadow: `0 0 8px ${badgeColor}` }}
        />
        <span>{badgeLabel}</span>
      </div>
    </div>
  );
}
