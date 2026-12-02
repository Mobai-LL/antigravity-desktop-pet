import type { AppSettings, QuotaSnapshot, StatusSnapshot } from '@agpet/core';
import { ChevronDown, GripVertical } from 'lucide-react';
import { getTranslations } from '../i18n';
import { describeOrbQuota } from '../lib/quota-display';
import type { ThemePalette } from '../styles/themes';
import { ArcRing } from './ArcRing';

interface CapsuleBarProps {
  snapshot: StatusSnapshot;
  quota: QuotaSnapshot | null;
  settings: AppSettings;
  theme: ThemePalette;
  onExpand: () => void;
  onDragStart: (e: React.MouseEvent) => void;
  onToggleOrbWindow?: () => void;
  interactive?: boolean;
}

export function CapsuleBar({
  snapshot,
  quota,
  settings,
  theme,
  onExpand,
  onDragStart,
  onToggleOrbWindow,
  interactive = true
}: CapsuleBarProps) {
  const t = getTranslations(settings.language);
  const activeCount = snapshot.mood.activeCount;
  const unread = snapshot.mood.unreadCount;

  const period = settings.orbWindow === 'weekly' ? 'weekly' : '5h';
  const gemini = describeOrbQuota('Gemini', quota?.gemini, period, settings.language);
  const claudeGpt = describeOrbQuota('Claude / GPT', quota?.claudeGpt, period, settings.language);

  const statusText =
    snapshot.mood.phase === 'error'
      ? settings.language === 'en'
        ? 'Error'
        : '出错啦'
      : activeCount > 0
        ? settings.language === 'en'
          ? `${activeCount} active`
          : `${activeCount} 进行中`
        : unread > 0
          ? settings.language === 'en'
            ? `${unread} done`
            : `${unread} 已完成`
          : t.idleShort;

  const orbPointerClass = interactive ? 'pointer-events-auto' : 'pointer-events-none';

  return (
    <div className="flex w-max shrink-0 items-center gap-1.5 whitespace-nowrap">
      {/* Left Floating Orb: Claude / GPT (Warm Coral) */}
      <button
        type="button"
        onClick={onToggleOrbWindow ?? onExpand}
        title={claudeGpt.title}
        aria-label={claudeGpt.title}
        className={`${orbPointerClass} flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full shadow-[0_3px_8px_rgba(251,146,60,0.22)] backdrop-blur-xl transition-transform hover:scale-105 active:scale-95`}
        style={{
          backgroundColor: theme.cardBg,
          color: theme.textPrimary
        }}
      >
        <ArcRing
          percent={claudeGpt.percent}
          size={40}
          strokeWidth={3.8}
          trackColor="rgba(251, 146, 60, 0.22)"
          fillColor="#FB923C"
          label={claudeGpt.label}
          labelClassName={
            claudeGpt.label.length >= 4
              ? 'text-[10.5px] font-bold leading-none tabular-nums'
              : 'text-[12px] font-bold leading-none tabular-nums'
          }
        />
      </button>

      {/* Center Status-Only Capsule Pill */}
      <div
        className="flex h-[32px] w-max shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 shadow-[0_8px_22px_rgba(30,20,56,0.22)] backdrop-blur-xl transition-all"
        style={{
          backgroundColor: theme.cardBg,
          borderColor: theme.cardBorder,
          color: theme.textPrimary
        }}
      >
        <button
          type="button"
          onMouseDown={onDragStart}
          title={settings.language === 'en' ? 'Drag to move' : '按住拖动'}
          className="shrink-0 cursor-grab p-0.5 opacity-60 hover:opacity-100 active:cursor-grabbing"
          style={{ color: theme.textMuted }}
        >
          <GripVertical className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={onExpand}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-left"
          title={settings.language === 'en' ? 'Expand card' : '点击展开完整卡片'}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor:
                snapshot.mood.phase === 'error'
                  ? '#F43F5E'
                  : activeCount > 0
                    ? '#10B981'
                    : unread > 0
                      ? '#F59E0B'
                      : theme.textMuted
            }}
          />
          <span className="whitespace-nowrap text-[11.5px] font-semibold leading-none">
            {statusText}
          </span>
          <ChevronDown
            className="h-3.5 w-3.5 shrink-0 opacity-75"
            style={{ color: theme.textSecondary }}
          />
        </button>
      </div>

      {/* Right Floating Orb: Gemini (Sky Blue) */}
      <button
        type="button"
        onClick={onToggleOrbWindow ?? onExpand}
        title={gemini.title}
        aria-label={gemini.title}
        className={`${orbPointerClass} flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full shadow-[0_3px_8px_rgba(14,165,233,0.22)] backdrop-blur-xl transition-transform hover:scale-105 active:scale-95`}
        style={{
          backgroundColor: theme.cardBg,
          color: theme.textPrimary
        }}
      >
        <ArcRing
          percent={gemini.percent}
          size={40}
          strokeWidth={3.8}
          trackColor="rgba(56, 189, 248, 0.22)"
          fillColor="#38BDF8"
          label={gemini.label}
          labelClassName={
            gemini.label.length >= 4
              ? 'text-[10.5px] font-bold leading-none tabular-nums'
              : 'text-[12px] font-bold leading-none tabular-nums'
          }
        />
      </button>
    </div>
  );
}
